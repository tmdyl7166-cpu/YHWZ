'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { all, get, run, tx, nowISO, setSetting, getSettings, generateInviteCode, writeAudit, DEVICE_INFO_CATEGORIES } = require('./db');
const { hashPassword, verifyPassword, tokenHash, can, permissionsFor, normalizePermissions, ROLES, MODULES } = require('./auth');
const M = require('./member');
const { MultipartParser } = require('./multipart');
const GeoIP = require('./geoip');

function allowedGeoCountries() {
  return String(getSettings().geoip_allowed_countries || '')
    .split(',')
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);
}

function countryIsOutsideAllowlist(code, allowed = allowedGeoCountries()) {
  return Boolean(code && allowed.length && !allowed.includes(code));
}

const SESSION_TTL = 7 * 24 * 3600 * 1000;
const COOKIE = 'ylsid';
const notificationStreams = new Set();
const MAX_NOTIFICATION_STREAMS = 100;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function send(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...headers
  });
  res.end(body);
}

function publishAdminEvent(type, payload) {
  const frame = `event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of notificationStreams) {
    const admin = loadAdmin(client.req);
    if (!admin || !can(admin, 'notifications') || client.res.destroyed || client.res.writableEnded) {
      client.close();
      continue;
    }
    if (!client.res.write(frame)) {
      client.close();
      client.res.end();
    }
  }
}

function notificationStream(ctx) {
  requirePerm(ctx, 'notifications');
  if (notificationStreams.size >= MAX_NOTIFICATION_STREAMS) {
    throw new HttpError(503, '实时通知连接已满，请稍后重试');
  }
  const res = ctx.res;
  const client = { req: ctx.req, res, close: null };
  const close = () => {
    clearInterval(heartbeat);
    notificationStreams.delete(client);
  };
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write(`event: ready\ndata: ${JSON.stringify({ connected: true })}\n\n`);
  notificationStreams.add(client);
  const heartbeat = setInterval(() => {
    const admin = loadAdmin(ctx.req);
    if (!admin || !can(admin, 'notifications') || res.destroyed || res.writableEnded) {
      res.end();
      close();
      return;
    }
    if (!res.write(': keep-alive\n\n')) {
      close();
      res.end();
    }
  }, 25000);
  client.close = close;
  res.on('close', close);
}

function closeNotificationStreams() {
  for (const client of notificationStreams) {
    client.close();
    if (!client.res.writableEnded) client.res.end();
  }
}

function readBody(req, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, '请求体过大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req, limit) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch (_) { throw new HttpError(400, 'JSON 格式错误'); }
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || '';
}

function loadAdmin(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const th = tokenHash(token);
  const row = get('SELECT * FROM sessions WHERE token_hash=?', th);
  if (!row) return null;
  if (Number(row.expires_at) < Date.now()) {
    run('DELETE FROM sessions WHERE token_hash=?', th);
    return null;
  }
  const admin = get('SELECT id, username, role, permissions_json, display_name, status, created_at, last_login_at FROM admins WHERE id=?', row.admin_id);
  if (!admin || !admin.status) return null;
  return admin;
}

function requireAuth(ctx) {
  if (!ctx.admin) throw new HttpError(401, '请先登录');
  return ctx.admin;
}

function requirePerm(ctx, moduleKey, mode = 'read') {
  const admin = requireAuth(ctx);
  if (!can(admin, moduleKey, mode)) throw new HttpError(403, '当前账号没有该操作权限');
  return admin;
}

function normalizeSlug(input, fallback) {
  const s = String(input || '').trim().toLowerCase().replace(/[^a-z0-9\-_]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return s || fallback;
}

function uniqueSlug(table, slug, excludeId) {
  let candidate = slug;
  let i = 2;
  while (true) {
    const row = get(`SELECT id FROM ${table} WHERE slug=?`, candidate);
    if (!row || Number(row.id) === Number(excludeId)) return candidate;
    candidate = `${slug}-${i++}`;
  }
}

function pageSnapshot(page) {
  return JSON.stringify({
    title: page.title,
    slug: page.slug,
    column_id: page.column_id,
    summary: page.summary,
    cover_url: page.cover_url,
    blocks: page.blocks,
    seo_title: page.seo_title,
    seo_keywords: page.seo_keywords,
    seo_desc: page.seo_desc,
    status: page.status
  });
}

function addRevision(page, kind, note, admin, payload) {
  run(
    'INSERT INTO revisions(page_id, kind, payload, snapshot, note, admin_id, username, created_at) VALUES(?,?,?,?,?,?,?,?)',
    page.id, kind, payload || page.blocks || '[]', pageSnapshot(page), note || '', admin ? admin.id : null, admin ? admin.username : 'system', nowISO()
  );
}

/* --------------------------- auth --------------------------- */

const loginAttempts = new Map();

function handleLogin(ctx) {
  const { username, password } = ctx.body || {};
  const key = `${ctx.ip}|${username}`;
  const rec = loginAttempts.get(key) || { count: 0, at: 0 };
  if (rec.count >= 8 && Date.now() - rec.at < 10 * 60 * 1000) {
    throw new HttpError(429, '尝试次数过多，请 10 分钟后再试');
  }
  if (!username || !password) throw new HttpError(400, '请输入账号和密码');
  const admin = get('SELECT * FROM admins WHERE username=?', String(username).trim());
  if (!admin || !verifyPassword(password, admin.password_hash, admin.salt)) {
    loginAttempts.set(key, { count: rec.count + 1, at: Date.now() });
    throw new HttpError(401, '账号或密码错误');
  }
  if (!admin.status) throw new HttpError(403, '该账号已被停用');
  loginAttempts.delete(key);
  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + SESSION_TTL;
  run('INSERT INTO sessions(token_hash, admin_id, expires_at, created_at, ip, ua) VALUES(?,?,?,?,?,?)',
    tokenHash(token), admin.id, expires, nowISO(), ctx.ip, String(ctx.req.headers['user-agent'] || '').slice(0, 300));
  run('UPDATE admins SET last_login_at=? WHERE id=?', nowISO(), admin.id);
  writeAudit(admin, 'login', 'auth', '登录后台', ctx.ip);
  const secure = /^https:/i.test(String(ctx.req.headers['x-forwarded-proto'] || '')) ? '; Secure' : '';
  ctx.res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Set-Cookie': `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL / 1000)}${secure}`,
    'Cache-Control': 'no-store'
  });
  ctx.res.end(JSON.stringify({ ok: true, admin: { id: admin.id, username: admin.username, role: admin.role, display_name: admin.display_name } }));
}

function handleLogout(ctx) {
  const token = parseCookies(ctx.req)[COOKIE];
  if (token) run('DELETE FROM sessions WHERE token_hash=?', tokenHash(token));
  ctx.res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    'Cache-Control': 'no-store'
  });
  ctx.res.end(JSON.stringify({ ok: true }));
}

/* --------------------------- pages --------------------------- */

function listPages(ctx) {
  const admin = requirePerm(ctx, 'pages');
  const q = ctx.query;
  let sql = `SELECT p.id, p.title, p.slug, p.column_id, p.summary, p.cover_url, p.status, p.is_home, p.sort_order,
    p.updated_at, p.published_at, p.blocks, p.published_blocks, c.name AS column_name
    FROM pages p LEFT JOIN columns c ON c.id = p.column_id WHERE 1=1`;
  const params = [];
  if (q.column) { sql += ' AND p.column_id=?'; params.push(Number(q.column)); }
  if (q.status) { sql += ' AND p.status=?'; params.push(q.status); }
  if (q.q) { sql += ' AND (p.title LIKE ? OR p.slug LIKE ?)'; params.push(`%${q.q}%`, `%${q.q}%`); }
  sql += ' ORDER BY p.is_home DESC, p.sort_order, p.id DESC';
  const rows = all(sql, ...params).map((r) => ({
    ...r,
    blocks: undefined,
    published_blocks: undefined,
    has_draft_changes: (r.blocks || '[]') !== (r.published_blocks || '[]')
  }));
  send(ctx.res, 200, { ok: true, items: rows, permissions: { write: can(admin, 'pages', 'write') } });
}

function getPage(ctx, id) {
  requirePerm(ctx, 'pages');
  const page = get('SELECT * FROM pages WHERE id=?', id);
  if (!page) throw new HttpError(404, '页面不存在');
  const revisions = all('SELECT id, kind, note, username, created_at FROM revisions WHERE page_id=? ORDER BY id DESC LIMIT 30', id);
  send(ctx.res, 200, { ok: true, item: page, revisions });
}

function createPage(ctx) {
  const admin = requirePerm(ctx, 'pages', 'write');
  const b = ctx.body || {};
  const title = String(b.title || '').trim();
  if (!title) throw new HttpError(400, '请填写页面标题');
  const slug = uniqueSlug('pages', normalizeSlug(b.slug || b.title, `page-${Date.now()}`), null);
  const t = nowISO();
  const r = run(
    `INSERT INTO pages(title, slug, column_id, summary, cover_url, blocks, status, is_home, sort_order, seo_title, seo_desc, created_at, updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    title, slug, b.column_id ? Number(b.column_id) : null, b.summary || '', b.cover_url || '',
    JSON.stringify(b.blocks || [{ id: 'blk_' + crypto.randomBytes(4).toString('hex'), type: 'richText', props: { html: '<p>开始编辑这一页的内容。</p>' } }]),
    'draft', 0, Number(b.sort_order) || 0, title, b.seo_desc || '', t, t
  );
  writeAudit(admin, 'create', 'page', `${title} (#${r.lastInsertRowid})`, ctx.ip);
  send(ctx.res, 200, { ok: true, id: Number(r.lastInsertRowid), slug });
}

function updatePage(ctx, id) {
  const admin = requirePerm(ctx, 'pages', 'write');
  const page = get('SELECT * FROM pages WHERE id=?', id);
  if (!page) throw new HttpError(404, '页面不存在');
  const b = ctx.body || {};
  const slug = b.slug ? uniqueSlug('pages', normalizeSlug(b.slug, page.slug), id) : page.slug;
  const blocks = Array.isArray(b.blocks) ? JSON.stringify(b.blocks) : page.blocks;
  run(
    `UPDATE pages SET title=?, slug=?, column_id=?, summary=?, cover_url=?, blocks=?, seo_title=?, seo_keywords=?, seo_desc=?, sort_order=?, updated_at=? WHERE id=?`,
    b.title !== undefined ? String(b.title) : page.title,
    slug,
    b.column_id !== undefined ? (b.column_id ? Number(b.column_id) : null) : page.column_id,
    b.summary !== undefined ? b.summary : page.summary,
    b.cover_url !== undefined ? b.cover_url : page.cover_url,
    blocks,
    b.seo_title !== undefined ? b.seo_title : page.seo_title,
    b.seo_keywords !== undefined ? b.seo_keywords : page.seo_keywords,
    b.seo_desc !== undefined ? b.seo_desc : page.seo_desc,
    b.sort_order !== undefined ? Number(b.sort_order) : page.sort_order,
    nowISO(),
    id
  );
  writeAudit(admin, 'update', 'page', `${page.title} (#${id}) 保存草稿`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function deletePage(ctx, id) {
  const admin = requirePerm(ctx, 'pages', 'write');
  const page = get('SELECT * FROM pages WHERE id=?', id);
  if (!page) throw new HttpError(404, '页面不存在');
  if (page.is_home) throw new HttpError(400, '首页不能删除');
  run('DELETE FROM revisions WHERE page_id=?', id);
  run('DELETE FROM pages WHERE id=?', id);
  writeAudit(admin, 'delete', 'page', `${page.title} (#${id})`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function publishPage(ctx, id) {
  const admin = requirePerm(ctx, 'publish', 'write');
  const page = get('SELECT * FROM pages WHERE id=?', id);
  if (!page) throw new HttpError(404, '页面不存在');
  const t = nowISO();
  run("UPDATE pages SET published_blocks=blocks, published_at=?, status='published', updated_at=? WHERE id=?", t, t, id);
  const fresh = get('SELECT * FROM pages WHERE id=?', id);
  addRevision(fresh, 'publish', '发布到前台', admin, page.blocks);
  writeAudit(admin, 'publish', 'page', `${page.title} (#${id})`, ctx.ip);
  send(ctx.res, 200, { ok: true, published_at: t });
}

function offlinePage(ctx, id) {
  const admin = requirePerm(ctx, 'publish', 'write');
  const page = get('SELECT * FROM pages WHERE id=?', id);
  if (!page) throw new HttpError(404, '页面不存在');
  if (page.is_home) throw new HttpError(400, '首页不能下线');
  run("UPDATE pages SET status='offline', updated_at=? WHERE id=?", nowISO(), id);
  writeAudit(admin, 'offline', 'page', `${page.title} (#${id})`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function rollbackPage(ctx, id, revisionId) {
  const admin = requirePerm(ctx, 'publish', 'write');
  const page = get('SELECT * FROM pages WHERE id=?', id);
  if (!page) throw new HttpError(404, '页面不存在');
  const rev = get('SELECT * FROM revisions WHERE id=? AND page_id=?', revisionId, id);
  if (!rev || !rev.snapshot) throw new HttpError(404, '该版本不存在或不可回滚');
  let snap;
  try { snap = JSON.parse(rev.snapshot); } catch (_) { throw new HttpError(400, '版本数据损坏'); }
  const currentSnap = pageSnapshot(page);
  run(
    'UPDATE pages SET title=?, blocks=?, published_blocks=?, seo_title=?, seo_keywords=?, seo_desc=?, summary=?, status=?, published_at=?, updated_at=? WHERE id=?',
    snap.title || page.title, snap.blocks, snap.blocks, snap.seo_title || '', snap.seo_keywords || '', snap.seo_desc || '',
    snap.summary || '', 'published', nowISO(), nowISO(), id
  );
  const fresh = get('SELECT * FROM pages WHERE id=?', id);
  run('INSERT INTO revisions(page_id, kind, payload, snapshot, note, admin_id, username, created_at) VALUES(?,?,?,?,?,?,?,?)',
    id, 'rollback-backup', page.blocks || '[]', currentSnap, '回滚前自动备份', admin.id, admin.username, nowISO());
  run('INSERT INTO revisions(page_id, kind, payload, snapshot, note, admin_id, username, created_at) VALUES(?,?,?,?,?,?,?,?)',
    id, 'rollback', fresh.blocks || '[]', pageSnapshot(fresh), `回滚到版本 #${rev.id}`, admin.id, admin.username, nowISO());
  writeAudit(admin, 'rollback', 'page', `${page.title} (#${id}) → 版本 #${rev.id}`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function duplicatePage(ctx, id) {
  const admin = requirePerm(ctx, 'pages', 'write');
  const page = get('SELECT * FROM pages WHERE id=?', id);
  if (!page) throw new HttpError(404, '页面不存在');
  const t = nowISO();
  const slug = uniqueSlug('pages', `${page.slug}-copy`, null);
  const r = run(
    `INSERT INTO pages(title, slug, column_id, summary, cover_url, blocks, status, is_home, sort_order, seo_title, seo_keywords, seo_desc, created_at, updated_at)
     VALUES(?,?,?,?,?,?,?,0,?,?,?,?,?,?)`,
    `${page.title}（副本）`, slug, page.column_id, page.summary, page.cover_url, page.blocks, 'draft',
    page.sort_order, page.seo_title, page.seo_keywords, page.seo_desc, t, t
  );
  writeAudit(admin, 'duplicate', 'page', `${page.title} → ${slug}`, ctx.ip);
  send(ctx.res, 200, { ok: true, id: Number(r.lastInsertRowid) });
}

function publishAll(ctx) {
  const admin = requirePerm(ctx, 'publish', 'write');
  const pending = all("SELECT * FROM pages WHERE published_blocks IS NULL OR published_blocks <> blocks OR status='draft'");
  const t = nowISO();
  tx(() => {
    for (const p of pending) {
      run("UPDATE pages SET published_blocks=blocks, published_at=?, status='published', updated_at=? WHERE id=?", t, t, p.id);
      run('INSERT INTO revisions(page_id, kind, payload, snapshot, note, admin_id, username, created_at) VALUES(?,?,?,?,?,?,?,?)',
        p.id, 'publish', p.blocks || '[]', pageSnapshot(p), '全站发布', admin.id, admin.username, t);
    }
  });
  writeAudit(admin, 'publish-all', 'site', `发布 ${pending.length} 个页面`, ctx.ip);
  send(ctx.res, 200, { ok: true, count: pending.length, published_at: t });
}

/* --------------------------- generic CRUD --------------------------- */

const SIMPLE_MODULES = {
  columns: {
    table: 'columns',
    fields: ['name', 'slug', 'parent_id', 'sort_order', 'visible', 'seo_title', 'seo_desc'],
    required: ['name'],
    order: 'sort_order, id'
  },
  banners: {
    table: 'banners',
    fields: ['title', 'subtitle', 'image_url', 'link_url', 'link_target', 'position', 'sort_order', 'visible'],
    required: ['image_url'],
    order: 'sort_order, id'
  },
  links: {
    table: 'links',
    fields: ['label', 'url', 'target', 'position', 'sort_order', 'visible'],
    required: ['label', 'url'],
    order: 'sort_order, id'
  },
  components: {
    table: 'components',
    fields: ['name', 'type', 'config', 'position', 'sort_order', 'visible'],
    required: ['name', 'type'],
    order: 'sort_order, id'
  },
  forms: {
    table: 'forms',
    fields: ['name', 'fields', 'submit_text', 'success_text'],
    required: ['name'],
    order: 'id DESC'
  },
  media: {
    table: 'media',
    fields: ['type', 'title', 'url', 'cover_url', 'mime', 'size', 'width', 'height', 'duration', 'sort_order'],
    required: ['url'],
    order: 'sort_order, id DESC'
  }
};

function coerceValue(field, value) {
  if (value === undefined) return undefined;
  if (['config', 'fields'].includes(field)) return typeof value === 'string' ? value : JSON.stringify(value || (field === 'fields' ? [] : {}));
  if (['sort_order', 'visible', 'parent_id', 'size', 'width', 'height', 'duration'].includes(field)) {
    if (value === '' || value === null) return field === 'parent_id' ? null : 0;
    return Number(value) || 0;
  }
  return value;
}

function moduleHandler(moduleKey) {
  const conf = SIMPLE_MODULES[moduleKey];
  const table = conf.table;
  return {
    list(ctx) {
      requirePerm(ctx, moduleKey);
      let sql = `SELECT * FROM ${table} ORDER BY ${conf.order}`;
      if (moduleKey === 'media' && ctx.query.type) {
        send(ctx.res, 200, { ok: true, items: all('SELECT * FROM media WHERE type=? ORDER BY sort_order, id DESC', ctx.query.type) });
        return;
      }
      send(ctx.res, 200, { ok: true, items: all(sql) });
    },
    create(ctx) {
      const admin = requirePerm(ctx, moduleKey, 'write');
      const b = ctx.body || {};
      for (const req of conf.required) if (!b[req]) throw new HttpError(400, `缺少必填项：${req}`);
      const row = {};
      for (const f of conf.fields) {
        let v = coerceValue(f, b[f]);
        if (v === undefined) continue;
        row[f] = v;
      }
      if (moduleKey === 'columns' || moduleKey === 'pages') {
        row.slug = uniqueSlug(table, normalizeSlug(row.slug || row.name || '', `${moduleKey}-${Date.now()}`), null);
      }
      const keys = Object.keys(row);
      const sql = `INSERT INTO ${table}(${keys.join(',')}, created_at) VALUES(${keys.map(() => '?').join(',')}, ?)`;
      const r = run(sql, ...keys.map((k) => row[k]), nowISO());
      writeAudit(admin, 'create', moduleKey, `#${r.lastInsertRowid} ${row.name || row.title || row.label || ''}`, ctx.ip);
      send(ctx.res, 200, { ok: true, id: Number(r.lastInsertRowid) });
    },
    update(ctx, id) {
      const admin = requirePerm(ctx, moduleKey, 'write');
      const existing = get(`SELECT * FROM ${table} WHERE id=?`, id);
      if (!existing) throw new HttpError(404, '记录不存在');
      const b = ctx.body || {};
      const sets = [];
      const params = [];
      for (const f of conf.fields) {
        if (b[f] === undefined) continue;
        let v = coerceValue(f, b[f]);
        if ((moduleKey === 'columns') && f === 'slug') v = uniqueSlug(table, normalizeSlug(v, existing.slug), id);
        sets.push(`${f}=?`);
        params.push(v);
      }
      if (!sets.length) { send(ctx.res, 200, { ok: true }); return; }
      run(`UPDATE ${table} SET ${sets.join(', ')} WHERE id=?`, ...params, id);
      writeAudit(admin, 'update', moduleKey, `#${id}`, ctx.ip);
      send(ctx.res, 200, { ok: true });
    },
    remove(ctx, id) {
      const admin = requirePerm(ctx, moduleKey, 'write');
      const existing = get(`SELECT * FROM ${table} WHERE id=?`, id);
      if (!existing) throw new HttpError(404, '记录不存在');
      if (moduleKey === 'columns') {
        const used = get('SELECT COUNT(*) AS c FROM pages WHERE column_id=?', id);
        if (used && used.c > 0) throw new HttpError(400, '该栏目下还有页面，不能删除');
      }
      if (moduleKey === 'forms') {
        run('DELETE FROM submissions WHERE form_id=?', id);
      }
      run(`DELETE FROM ${table} WHERE id=?`, id);
      writeAudit(admin, 'delete', moduleKey, `#${id}`, ctx.ip);
      send(ctx.res, 200, { ok: true });
    },
    move(ctx, id) {
      const admin = requirePerm(ctx, moduleKey, 'write');
      const dir = (ctx.body || {}).direction === 'up' ? -1 : 1;
      const rows = all(`SELECT id, sort_order FROM ${table} ORDER BY ${conf.order}`);
      const idx = rows.findIndex((r) => Number(r.id) === Number(id));
      if (idx < 0) throw new HttpError(404, '记录不存在');
      const swap = rows[idx + dir];
      if (!swap) { send(ctx.res, 200, { ok: true }); return; }
      tx(() => {
        run(`UPDATE ${table} SET sort_order=? WHERE id=?`, Number(swap.sort_order), id);
        run(`UPDATE ${table} SET sort_order=? WHERE id=?`, Number(rows[idx].sort_order), swap.id);
      });
      writeAudit(admin, 'move', moduleKey, `#${id} ${dir < 0 ? '上移' : '下移'}`, ctx.ip);
      send(ctx.res, 200, { ok: true });
    }
  };
}

/* --------------------------- uploads --------------------------- */

async function handleUpload(ctx) {
  const admin = requirePerm(ctx, 'media', 'write');
  const ct = String(ctx.req.headers['content-type'] || '');
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(ct);
  if (!ct.startsWith('multipart/form-data') || !m) throw new HttpError(400, '请使用 multipart/form-data 上传');
  const boundary = m[1] || m[2];
  const uploadDir = ctx.uploadDir;
  const parser = new MultipartParser(boundary, {
    limit: 320 * 1024 * 1024,
    maxFileSize: 300 * 1024 * 1024,
    uploadDir
  });
  await new Promise((resolve, reject) => {
    ctx.req.on('data', (c) => parser.feed(c));
    ctx.req.on('end', resolve);
    ctx.req.on('error', reject);
  });
  const out = parser.end();
  if (out.error) {
    for (const f of out.files) { try { fs.unlinkSync(path.join(uploadDir, f.stored)); } catch (_) { /* ignore */ } }
    throw new HttpError(400, out.error);
  }
  if (!out.files.length) throw new HttpError(400, '没有收到文件');

  const replaceId = out.fields.replaceId ? Number(out.fields.replaceId) : 0;
  const created = [];
  const t = nowISO();
  for (const f of out.files) {
    if (replaceId) {
      const old = get('SELECT * FROM media WHERE id=?', replaceId);
      if (old) {
        run('UPDATE media SET type=?, url=?, mime=?, size=?, title=?, created_at=? WHERE id=?',
          f.kind, f.path, f.mime, f.size, out.fields.title || old.title, t, replaceId);
        if (old.url && old.url.startsWith('/uploads/') && !old.url.includes('/seed/')) {
          try { fs.unlinkSync(path.join(uploadDir, path.basename(old.url))); } catch (_) { /* ignore */ }
        }
        created.push(get('SELECT * FROM media WHERE id=?', replaceId));
        continue;
      }
    }
    const r = run('INSERT INTO media(type, title, url, cover_url, mime, size, sort_order, created_at) VALUES(?,?,?,?,?,?,?,?)',
      f.kind, out.fields.title || f.filename.replace(/\.[^.]+$/, ''), f.path, '', f.mime, f.size, Date.now() % 100000, t);
    created.push(get('SELECT * FROM media WHERE id=?', r.lastInsertRowid));
  }
  writeAudit(admin, 'upload', 'media', created.map((c) => c.url).join(', ').slice(0, 200), ctx.ip);
  send(ctx.res, 200, { ok: true, items: created });
}

function removeManagedPackage(ctx, url, retainedUrls) {
  const match = /^\/uploads\/(package-[a-z0-9]+-[a-f0-9]{12}\.(?:apk|exe|msi))$/i.exec(String(url || ''));
  if (!match || retainedUrls.includes(url)) return;
  try { fs.unlinkSync(path.join(ctx.uploadDir, match[1])); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function uploadDownloadPackage(ctx, platform) {
  const admin = requirePerm(ctx, 'settings', 'write');
  if (!['windows', 'android'].includes(platform)) throw new HttpError(400, '平台无效');
  const ct = String(ctx.req.headers['content-type'] || '');
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(ct);
  if (!ct.startsWith('multipart/form-data') || !m) throw new HttpError(400, '请使用 multipart/form-data 上传');
  const parser = new MultipartParser(m[1] || m[2], {
    limit: 510 * 1024 * 1024,
    maxFileSize: 500 * 1024 * 1024,
    uploadDir: ctx.uploadDir,
    prefix: 'package-',
    allowPackages: true
  });
  await new Promise((resolve, reject) => {
    ctx.req.on('data', (chunk) => parser.feed(chunk));
    ctx.req.on('end', resolve);
    ctx.req.on('error', reject);
  });
  const out = parser.end();
  const discardFiles = () => {
    for (const file of out.files) {
      try { fs.unlinkSync(path.join(ctx.uploadDir, path.basename(file.stored))); } catch (_) { /* ignore */ }
    }
  };
  if (out.error) {
    discardFiles();
    throw new HttpError(400, out.error);
  }
  if (Object.keys(out.fields).length || out.files.length !== 1) {
    discardFiles();
    throw new HttpError(400, '请只上传一个安装包文件');
  }
  const file = out.files[0];
  const allowed = platform === 'android' ? ['apk'] : ['exe', 'msi'];
  if (file.kind !== 'package' || !allowed.includes(path.extname(file.stored).slice(1).toLowerCase())) {
    discardFiles();
    throw new HttpError(400, platform === 'android' ? 'Android 安装包必须为 APK 文件' : 'Windows 安装包必须为 EXE 或 MSI 文件');
  }

  const key = platform === 'windows' ? 'download_windows_url' : 'download_android_url';
  const settings = getSettings();
  const oldUrl = settings[key] || '';
  setSetting(key, file.path);
  const updatedSettings = getSettings();
  removeManagedPackage(ctx, oldUrl, [updatedSettings.download_windows_url, updatedSettings.download_android_url]);
  writeAudit(admin, 'upload', 'download_package', platform, ctx.ip);
  send(ctx.res, 200, { ok: true, url: file.path, settings: updatedSettings });
}

function deleteDownloadPackage(ctx, platform) {
  const admin = requirePerm(ctx, 'settings', 'write');
  if (!['windows', 'android'].includes(platform)) throw new HttpError(400, '平台无效');
  const key = platform === 'windows' ? 'download_windows_url' : 'download_android_url';
  const oldUrl = getSettings()[key] || '';
  setSetting(key, '');
  const settings = getSettings();
  removeManagedPackage(ctx, oldUrl, [settings.download_windows_url, settings.download_android_url]);
  writeAudit(admin, 'delete', 'download_package', platform, ctx.ip);
  send(ctx.res, 200, { ok: true, settings });
}

function deleteMedia(ctx, id) {
  const admin = requirePerm(ctx, 'media', 'write');
  const row = get('SELECT * FROM media WHERE id=?', id);
  if (!row) throw new HttpError(404, '文件不存在');
  run('DELETE FROM media WHERE id=?', id);
  if (row.url && row.url.startsWith('/uploads/') && !row.url.includes('/seed/')) {
    try { fs.unlinkSync(path.join(ctx.uploadDir, path.basename(row.url))); } catch (_) { /* ignore */ }
  }
  writeAudit(admin, 'delete', 'media', row.url, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

/* --------------------------- settings / admins / misc --------------------------- */

function saveSettings(ctx) {
  const admin = requirePerm(ctx, 'settings', 'write');
  const b = ctx.body || {};
  let allowedCountries;
  if (b.geoip_allowed_countries !== undefined) {
    const raw = String(b.geoip_allowed_countries).trim();
    allowedCountries = raw ? [...new Set(raw.split(/[,\s]+/).map((code) => code.toUpperCase()))] : [];
    if (allowedCountries.length > 250 || allowedCountries.some((code) => !/^[A-Z]{2}$/.test(code))) {
      throw new HttpError(400, '国家白名单请填写逗号分隔的 ISO 两位国家代码，例如 US, CA');
    }
  }
  let activationRewardTiers;
  if (b.activation_reward_tiers !== undefined) {
    try { activationRewardTiers = M.normalizeActivationRewardTiers(b.activation_reward_tiers); } catch (error) {
      throw new HttpError(400, error.message);
    }
  }
  const allowed = ['site_name', 'site_full_name', 'site_slogan', 'logo_text', 'logo_url', 'seo_title', 'seo_keywords', 'seo_description',
    'domain', 'footer_text', 'contact_phone', 'contact_email', 'contact_address', 'icp', 'copyright', 'theme_color',
    'contact_modal_title', 'contact_modal_lead', 'contact_modal_body', 'contact_modal_note', 'contact_modal_link_label', 'contact_modal_link_url',
    'points_label', 'member_welcome_points', 'member_register_open', 'support_url', 'live_url', 'member_notice',
    'download_banner_title', 'download_banner_enabled', 'activation_reward_tiers', 'geoip_allowed_countries'];
  const guarded = ['member_welcome_points', 'member_register_open', 'support_url', 'live_url', 'contact_modal_link_url', 'download_banner_enabled', 'download_banner_title', 'activation_reward_tiers', 'geoip_allowed_countries'];
  for (const k of allowed) {
    if (b[k] === undefined || guarded.includes(k)) continue;
    setSetting(k, String(b[k]).trim());
  }

  // 会员相关设置需要校验，避免把前台弄坏
  if (b.member_welcome_points !== undefined) {
    const v = Number(b.member_welcome_points);
    if (!Number.isInteger(v) || v < 0 || v > 1000000) throw new HttpError(400, '注册赠送积分需为 0 - 1000000 的整数');
    setSetting('member_welcome_points', String(v));
  }
  if (b.member_register_open !== undefined) {
    setSetting('member_register_open', String(b.member_register_open) === '1' ? '1' : '0');
  }
  if (b.activation_reward_tiers !== undefined) {
    setSetting('activation_reward_tiers', JSON.stringify(activationRewardTiers));
  }
  if (allowedCountries !== undefined) setSetting('geoip_allowed_countries', allowedCountries.join(','));
  if (b.download_banner_enabled !== undefined) {
    if (!['0', '1', 0, 1, true, false].includes(b.download_banner_enabled)) {
      throw new HttpError(400, '下载横幅开关无效');
    }
    setSetting('download_banner_enabled', b.download_banner_enabled === '1' || b.download_banner_enabled === 1 || b.download_banner_enabled === true ? '1' : '0');
  }
  if (b.download_banner_title !== undefined) {
    const title = String(b.download_banner_title).trim();
    if (title.length > 100) throw new HttpError(400, '下载横幅标题不能超过 100 个字符');
    setSetting('download_banner_title', title);
  }
  for (const k of ['support_url', 'live_url', 'contact_modal_link_url']) {
    if (b[k] === undefined) continue;
    const v = String(b[k]).trim();
    if (v === '') { setSetting(k, ''); continue; }
    if (!/^https?:\/\/[^\s]+$/i.test(v)) throw new HttpError(400, '客服 / 直播地址需以 http:// 或 https:// 开头');
    if (v.length > 500) throw new HttpError(400, '地址过长（上限 500 字符）');
    setSetting(k, v);
  }
  if (b.points_label !== undefined && String(b.points_label).trim() === '') setSetting('points_label', '积分');

  writeAudit(admin, 'update', 'settings', Object.keys(b).join(','), ctx.ip);
  send(ctx.res, 200, { ok: true, settings: getSettings(), geoip: GeoIP.getStatus() });
}

function listAdmins(ctx) {
  const admin = requirePerm(ctx, 'admins');
  if (admin.role !== 'super') throw new HttpError(403, '只有超级管理员可以管理管理员账号');
  const items = all('SELECT id, username, role, permissions_json, display_name, status, created_at, last_login_at FROM admins ORDER BY id')
    .map((item) => ({ ...item, permissions_json: undefined, permissions: permissionsFor(item) }));
  send(ctx.res, 200, {
    ok: true,
    items,
    roles: Object.entries(ROLES).map(([key, value]) => ({
      key, label: value.label, read: [...value.read], write: [...value.write]
    })),
    modules: MODULES
  });
}

function createAdmin(ctx) {
  const admin = requirePerm(ctx, 'admins', 'write');
  if (admin.role !== 'super') throw new HttpError(403, '只有超级管理员可以管理管理员账号');
  const b = ctx.body || {};
  const username = String(b.username || '').trim();
  const password = String(b.password || '');
  if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username)) throw new HttpError(400, '账号需为 3-24 位字母、数字、下划线');
  if (password.length < 8) throw new HttpError(400, '密码至少 8 位');
  if (!ROLES[b.role]) throw new HttpError(400, '角色不合法');
  let permissions = null;
  if (b.permissions !== undefined) {
    try { permissions = normalizePermissions(b.permissions, b.role); } catch (error) {
      throw new HttpError(400, error.message);
    }
  }
  if (get('SELECT id FROM admins WHERE username=?', username)) throw new HttpError(400, '该账号已存在');
  const h = hashPassword(password);
  const r = run('INSERT INTO admins(username, password_hash, salt, role, permissions_json, display_name, status, created_at) VALUES(?,?,?,?,?,?,1,?)',
    username, h.hash, h.salt, b.role, permissions ? JSON.stringify(permissions) : null, b.display_name || username, nowISO());
  const grants = permissions || { read: ROLES[b.role].read, write: ROLES[b.role].write };
  writeAudit(admin, 'create', 'admin',
    `${username} (${b.role}); read=${grants.read.join(',')}; write=${grants.write.join(',')}`, ctx.ip);
  send(ctx.res, 200, { ok: true, id: Number(r.lastInsertRowid) });
}

function updateAdmin(ctx, id) {
  const admin = requirePerm(ctx, 'admins', 'write');
  if (admin.role !== 'super') throw new HttpError(403, '只有超级管理员可以管理管理员账号');
  const target = get('SELECT * FROM admins WHERE id=?', id);
  if (!target) throw new HttpError(404, '账号不存在');
  const b = ctx.body || {};
  if (b.role && !ROLES[b.role]) throw new HttpError(400, '角色不合法');
  const nextRole = b.role || target.role;
  const nextStatus = b.status === undefined ? Number(target.status) : (Number(b.status) ? 1 : 0);
  if (target.role === 'super' && target.status && (nextRole !== 'super' || !nextStatus) &&
      Number(get("SELECT COUNT(*) AS count FROM admins WHERE role='super' AND status=1").count) <= 1) {
    throw new HttpError(400, '至少需要保留一个可用的超级管理员账号');
  }
  let permissions;
  if (b.permissions !== undefined) {
    try { permissions = normalizePermissions(b.permissions, nextRole); } catch (error) {
      throw new HttpError(400, error.message);
    }
  }
  if (Number(id) === Number(admin.id) && b.status !== undefined && !b.status) throw new HttpError(400, '不能停用自己的账号');
  if (Number(id) === 1 && b.role && b.role !== 'super') throw new HttpError(400, '内置超级管理员角色不可变更');
  const sets = [];
  const params = [];
  for (const f of ['role', 'display_name', 'status']) {
    if (b[f] === undefined) continue;
    sets.push(`${f}=?`);
    params.push(f === 'status' ? Number(b[f]) : b[f]);
  }
  if (b.permissions !== undefined || (b.role && b.role !== target.role)) {
    sets.push('permissions_json=?');
    params.push(permissions ? JSON.stringify(permissions) : null);
  }
  if (b.password) {
    if (String(b.password).length < 8) throw new HttpError(400, '密码至少 8 位');
    const h = hashPassword(String(b.password));
    sets.push('password_hash=?', 'salt=?');
    params.push(h.hash, h.salt);
    run('DELETE FROM sessions WHERE admin_id=?', id);
  }
  if (sets.length) {
    run(`UPDATE admins SET ${sets.join(', ')} WHERE id=?`, ...params, id);
    if (b.role !== undefined || b.permissions !== undefined || b.status !== undefined) {
      run('DELETE FROM sessions WHERE admin_id=?', id);
    }
  }
  const updated = get('SELECT role, permissions_json FROM admins WHERE id=?', id);
  const grants = permissionsFor(updated);
  writeAudit(admin, 'update', 'admin',
    `#${id} ${target.username} (${updated.role}); read=${grants.read.join(',')}; write=${grants.write.join(',')}`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function deleteAdmin(ctx, id) {
  const admin = requirePerm(ctx, 'admins', 'write');
  if (admin.role !== 'super') throw new HttpError(403, '只有超级管理员可以管理管理员账号');
  if (Number(id) === 1) throw new HttpError(400, '内置超级管理员不能删除');
  if (Number(id) === Number(admin.id)) throw new HttpError(400, '不能删除当前登录账号');
  const target = get('SELECT * FROM admins WHERE id=?', id);
  if (!target) throw new HttpError(404, '账号不存在');
  if (target.role === 'super' && target.status &&
      Number(get("SELECT COUNT(*) AS count FROM admins WHERE role='super' AND status=1").count) <= 1) {
    throw new HttpError(400, '至少需要保留一个可用的超级管理员账号');
  }
  run('DELETE FROM sessions WHERE admin_id=?', id);
  run('DELETE FROM admins WHERE id=?', id);
  writeAudit(admin, 'delete', 'admin', target.username, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function changeOwnPassword(ctx) {
  const admin = requireAuth(ctx);
  const b = ctx.body || {};
  const row = get('SELECT * FROM admins WHERE id=?', admin.id);
  if (!verifyPassword(b.oldPassword || '', row.password_hash, row.salt)) throw new HttpError(400, '原密码不正确');
  if (String(b.newPassword || '').length < 8) throw new HttpError(400, '新密码至少 8 位');
  const h = hashPassword(String(b.newPassword));
  run('UPDATE admins SET password_hash=?, salt=? WHERE id=?', h.hash, h.salt, admin.id);
  run('DELETE FROM sessions WHERE admin_id=? AND token_hash<>?', admin.id, tokenHash(parseCookies(ctx.req)[COOKIE] || ''));
  writeAudit(admin, 'password', 'admin', '修改本人密码', ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function stats(ctx) {
  requirePerm(ctx, 'dashboard');
  const counts = {};
  if (can(ctx.admin, 'pages')) {
    counts.pages = get('SELECT COUNT(*) AS c FROM pages').c;
    counts.published = get("SELECT COUNT(*) AS c FROM pages WHERE status='published'").c;
    counts.drafts = get("SELECT COUNT(*) AS c FROM pages WHERE status<>'published' OR published_blocks IS NULL OR published_blocks <> blocks").c;
  }
  if (can(ctx.admin, 'columns')) counts.columns = get('SELECT COUNT(*) AS c FROM columns').c;
  if (can(ctx.admin, 'media')) {
    counts.media = get('SELECT COUNT(*) AS c FROM media').c;
    counts.images = get("SELECT COUNT(*) AS c FROM media WHERE type='image'").c;
    counts.videos = get("SELECT COUNT(*) AS c FROM media WHERE type='video'").c;
  }
  if (can(ctx.admin, 'forms')) {
    counts.leads = get('SELECT COUNT(*) AS c FROM submissions').c;
    counts.unread = get('SELECT COUNT(*) AS c FROM submissions WHERE is_read=0').c;
  }
  if (can(ctx.admin, 'members')) {
    counts.members = get('SELECT COUNT(*) AS c FROM members').c;
    counts.members_active = get('SELECT COUNT(*) AS c FROM members WHERE status=1').c;
    counts.points_total = get('SELECT COALESCE(SUM(points),0) AS c FROM members').c;
  }
  const recent = can(ctx.admin, 'pages')
    ? all('SELECT id, title, slug, status, updated_at, published_at FROM pages ORDER BY updated_at DESC LIMIT 6') : [];
  const leads = can(ctx.admin, 'forms')
    ? all('SELECT s.id, s.data, s.created_at, s.is_read, f.name AS form_name FROM submissions s LEFT JOIN forms f ON f.id=s.form_id ORDER BY s.id DESC LIMIT 5') : [];
  const publishLog = can(ctx.admin, 'publish') || can(ctx.admin, 'audit')
    ? all("SELECT id, page_id, kind, note, username, created_at FROM revisions ORDER BY id DESC LIMIT 8") : [];
  send(ctx.res, 200, { ok: true, counts, recent, leads, publishLog });
}

function listAudit(ctx) {
  requirePerm(ctx, 'audit');
  const limit = Math.min(Number(ctx.query.limit) || 100, 300);
  send(ctx.res, 200, { ok: true, items: all('SELECT * FROM audit ORDER BY id DESC LIMIT ?', limit) });
}

function listSubmissions(ctx) {
  requirePerm(ctx, 'forms');
  const items = all('SELECT s.*, f.name AS form_name FROM submissions s LEFT JOIN forms f ON f.id=s.form_id ORDER BY s.id DESC LIMIT 200');
  send(ctx.res, 200, { ok: true, items });
}

function markSubmission(ctx, id) {
  requirePerm(ctx, 'forms', 'write');
  run('UPDATE submissions SET is_read=1 WHERE id=?', id);
  send(ctx.res, 200, { ok: true });
}

function deleteSubmission(ctx, id) {
  requirePerm(ctx, 'forms', 'write');
  run('DELETE FROM submissions WHERE id=?', id);
  send(ctx.res, 200, { ok: true });
}

function submitLead(ctx) {
  const b = ctx.body || {};
  try {
    const formId = Number(b.formId) || 1;
    const form = get('SELECT * FROM forms WHERE id=?', formId);
    if (!form) throw new HttpError(404, '表单不存在');
    let fields = [];
    try { fields = JSON.parse(form.fields || '[]'); } catch (_) { fields = []; }
    const data = {};
    for (const f of fields) {
      const v = String((b.data || {})[f.key] ?? '').trim();
      if (f.required && !v) throw new HttpError(400, `请填写${f.label}`);
      if (v.length > 2000) throw new HttpError(400, `${f.label}内容过长`);
      data[f.key] = v;
    }
    if (!Object.values(data).some((v) => v)) throw new HttpError(400, 'Please fill in the form');
    const r = run('INSERT INTO submissions(form_id, data, ip, ua, created_at) VALUES(?,?,?,?,?)',
      formId, JSON.stringify(data), ctx.ip, String(ctx.req.headers['user-agent'] || '').slice(0, 300), nowISO());
    recordVerifiedAnalyticsEvent(ctx, b.analytics, 'form_submit', 'contact', 'success');
    send(ctx.res, 200, { ok: true, id: Number(r.lastInsertRowid), message: form.success_text });
  } catch (error) {
    if (error.status && error.status < 500) {
      recordVerifiedAnalyticsEvent(ctx, b.analytics, 'form_submit', 'contact', 'failure');
    }
    throw error;
  }
}

/* --------------------------- 会员：前台自助 --------------------------- */

function requireMember(ctx) {
  const m = M.getMemberFromReq(ctx.req);
  if (!m) throw new HttpError(401, 'Please log in first');
  return m;
}

function sendMember(ctx, member, token, status) {
  const settings = getSettings();
  const payload = {
    ok: true,
    member: { ...M.publicMember(member), code: M.memberCode(member.id) },
    points_label: settings.points_label || 'Credits'
  };
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (token) headers['Set-Cookie'] = M.cookieHeader(token, ctx.req, Math.floor(M.SESSION_TTL / 1000));
  ctx.res.writeHead(status || 200, headers);
  ctx.res.end(JSON.stringify(payload));
}

function memberRegister(ctx) {
  const b = ctx.body || {};
  let out;
  try {
    out = M.registerMember({
      username: b.username,
      password: b.password,
      nickname: b.nickname,
      inviteCode: b.inviteCode,
      captchaToken: b.captchaToken,
      captchaAnswer: b.captchaAnswer,
      ip: ctx.ip,
      req: ctx.req
    });
  } catch (error) {
    if (error.status && error.status < 500) recordVerifiedAnalyticsEvent(ctx, b.analytics, 'member_action', 'registration', 'failure');
    throw error;
  }
  recordVerifiedAnalyticsEvent(ctx, b.analytics, 'member_action', 'registration', 'success', out.member);
  writeAudit(null, 'member_register', 'member', `${out.member.username} (#${out.member.id})`, ctx.ip);
  sendMember(ctx, out.member, out.token);
}

function memberRegistrationCaptcha(ctx) {
  send(ctx.res, 200, { ok: true, ...M.createRegistrationCaptcha() });
}

function memberLogin(ctx) {
  const b = ctx.body || {};
  let out;
  try {
    out = M.loginMember({ username: b.username, password: b.password, ip: ctx.ip, req: ctx.req });
  } catch (error) {
    if (error.status === 401) recordVerifiedAnalyticsEvent(ctx, b.analytics, 'member_action', 'login', 'failure');
    throw error;
  }
  recordVerifiedAnalyticsEvent(ctx, b.analytics, 'member_action', 'login', 'success', out.member);
  sendMember(ctx, out.member, out.token);
}

function memberLogout(ctx) {
  const member = M.getMemberFromReq(ctx.req);
  const body = ctx.body || {};
  if (member) recordVerifiedAnalyticsEvent(ctx, body.analytics, 'member_action', 'logout', 'success', member);
  M.logoutMember(ctx.req);
  ctx.res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Set-Cookie': `${M.MEMBER_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
    'Cache-Control': 'no-store'
  });
  ctx.res.end(JSON.stringify({ ok: true }));
}

function memberMe(ctx) {
  const member = requireMember(ctx);
  const binding = get(
    'SELECT id,status,review_note,created_at,reviewed_at FROM member_binding_requests WHERE member_id=? ORDER BY id DESC LIMIT 1',
    member.id
  );
  send(ctx.res, 200, {
    ok: true,
    member: { ...M.publicMember(member), code: M.memberCode(member.id) },
    points: M.listPoints(member.id, 30),
    actions: M.listActions(member.id, 30),
    binding: binding || null,
    points_label: getSettings().points_label || 'Credits',
    notice: getSettings().member_notice || ''
  });
}

function normalizeBindingFields(input) {
  if (!Array.isArray(input) || input.length > 20) throw new HttpError(400, '绑定表单最多可配置 20 个字段');
  const keys = new Set();
  return input.map((item) => {
    const key = String(item && item.key || '').trim();
    const label = String(item && item.label || '').trim();
    const type = String(item && item.type || 'text');
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key) || keys.has(key)) {
      throw new HttpError(400, '绑定表单字段标识无效或重复');
    }
    keys.add(key);
    if (!label || label.length > 60) throw new HttpError(400, '字段名称需为 1-60 个字符');
    if (!['text', 'email', 'tel', 'textarea', 'select'].includes(type)) {
      throw new HttpError(400, '字段类型无效');
    }
    if (item.required !== undefined && typeof item.required !== 'boolean') {
      throw new HttpError(400, '字段必填设置无效');
    }
    let options = [];
    if (type === 'select') {
      if (!Array.isArray(item.options) || item.options.length < 1 || item.options.length > 20) {
        throw new HttpError(400, '下拉选项需为 1-20 项');
      }
      options = item.options.map((option) => String(option).trim());
      if (options.some((option) => !option || option.length > 80) || new Set(options).size !== options.length) {
        throw new HttpError(400, '下拉选项不能为空、不能重复且不能超过 80 个字符');
      }
    }
    return { key, label, type, required: Boolean(item.required), options };
  });
}

function getBindingFields() {
  const raw = getSettings().member_binding_fields || '[]';
  let fields;
  try { fields = JSON.parse(raw); } catch (_) { throw new HttpError(500, '绑定表单配置格式错误'); }
  return normalizeBindingFields(fields);
}

function submitMemberBinding(ctx) {
  const member = requireMember(ctx);
  const fields = getBindingFields();
  if (!fields.length) throw new HttpError(409, '绑定申请暂未开放');
  const data = ctx.body && ctx.body.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, '请填写绑定信息');
  const allowedKeys = new Set(fields.map((field) => field.key));
  if (Object.keys(data).some((key) => !allowedKeys.has(key))) throw new HttpError(400, '提交字段与当前表单不一致，请刷新后重试');

  const values = {};
  for (const field of fields) {
    const rawValue = data[field.key];
    if (rawValue != null && typeof rawValue !== 'string') throw new HttpError(400, `${field.label} 格式无效`);
    const value = String(rawValue == null ? '' : rawValue).trim();
    if (field.required && !value) throw new HttpError(400, `${field.label} 为必填项`);
    if (value.length > (field.type === 'textarea' ? 1000 : 200)) {
      throw new HttpError(400, `${field.label} 内容过长`);
    }
    if (field.type === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      throw new HttpError(400, `${field.label} 格式无效`);
    }
    if (field.type === 'tel' && value && !/^[+0-9(). -]{3,30}$/.test(value)) {
      throw new HttpError(400, `${field.label} 格式无效`);
    }
    if (field.type === 'select' && value && !field.options.includes(value)) {
      throw new HttpError(400, `${field.label} 选项无效`);
    }
    values[field.key] = value;
  }

  const latest = get('SELECT status FROM member_binding_requests WHERE member_id=? ORDER BY id DESC LIMIT 1', member.id);
  if (latest && latest.status === 'pending') throw new HttpError(409, '你的绑定申请正在审核中');
  if (latest && latest.status === 'approved') throw new HttpError(409, '该账号的绑定申请已通过');

  const createdAt = nowISO();
  const result = run(
    'INSERT INTO member_binding_requests(member_id,fields_json,status,created_at) VALUES(?,?,?,?)',
    member.id, JSON.stringify({
      fields: fields.map(({ key, label, type, required }) => ({ key, label, type, required })),
      values
    }), 'pending', createdAt
  );
  M.logAction(member.id, 'Binding request submitted', `request #${Number(result.lastInsertRowid)}`, ctx.ip);
  recordVerifiedAnalyticsEvent(ctx, (ctx.body || {}).analytics, 'member_action', 'binding_request', 'success', member);
  send(ctx.res, 200, {
    ok: true,
    binding: { id: Number(result.lastInsertRowid), status: 'pending', created_at: createdAt }
  });
}

function getMemberBindingConfig(ctx) {
  requirePerm(ctx, 'members');
  send(ctx.res, 200, { ok: true, fields: getBindingFields(), permissions: { write: can(ctx.admin, 'members', 'write') } });
}

function saveMemberBindingConfig(ctx) {
  const admin = requirePerm(ctx, 'members', 'write');
  const fields = normalizeBindingFields((ctx.body || {}).fields);
  setSetting('member_binding_fields', JSON.stringify(fields));
  writeAudit(admin, 'update', 'member_binding_config', `${fields.length} field(s)`, ctx.ip);
  send(ctx.res, 200, { ok: true, fields });
}

function listMemberBindingRequests(ctx) {
  requirePerm(ctx, 'members');
  const status = String(ctx.query.status || 'pending');
  if (!['pending', 'approved', 'rejected', 'all'].includes(status)) throw new HttpError(400, '审核状态筛选无效');
  const q = String(ctx.query.q || '').trim().slice(0, 100);
  const where = [];
  const params = [];
  if (status !== 'all') { where.push('r.status=?'); params.push(status); }
  if (q) { where.push('(m.username LIKE ? OR m.nickname LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const items = all(
    `SELECT r.id,r.member_id,r.status,r.created_at,r.reviewed_at,r.reviewed_by,m.username,m.nickname
     FROM member_binding_requests r JOIN members m ON m.id=r.member_id ${clause}
     ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.id DESC LIMIT 200`,
    ...params
  );
  send(ctx.res, 200, { ok: true, items, permissions: { write: can(ctx.admin, 'members', 'write') } });
}

function getMemberBindingRequest(ctx, id) {
  const admin = requirePerm(ctx, 'members');
  const request = get(
    `SELECT r.id,r.member_id,r.fields_json,r.status,r.review_note,r.reviewed_by,r.created_at,r.reviewed_at,
      m.username,m.nickname FROM member_binding_requests r JOIN members m ON m.id=r.member_id WHERE r.id=?`,
    Number(id)
  );
  if (!request) throw new HttpError(404, '绑定申请不存在');
  writeAudit(admin, 'view', 'member_binding_request', `#${request.id} · ${request.username}`, ctx.ip);
  let values;
  try { values = JSON.parse(request.fields_json); } catch (_) { throw new HttpError(500, '申请数据格式错误'); }
  if (!values || !Array.isArray(values.fields) || !values.values || typeof values.values !== 'object') {
    throw new HttpError(500, '申请数据格式错误');
  }
  send(ctx.res, 200, { ok: true, request: { ...request, fields_json: undefined, fields: values.fields, values: values.values } });
}

function reviewMemberBindingRequest(ctx, id) {
  const admin = requirePerm(ctx, 'members', 'write');
  const decision = String((ctx.body || {}).decision || '');
  if (!['approved', 'rejected'].includes(decision)) throw new HttpError(400, '审核结果无效');
  const note = String((ctx.body || {}).reviewNote || '').trim();
  if (note.length > 500) throw new HttpError(400, '审核备注不能超过 500 个字符');
  const request = get(
    'SELECT r.id,r.member_id,r.status,m.username FROM member_binding_requests r JOIN members m ON m.id=r.member_id WHERE r.id=?',
    Number(id)
  );
  if (!request) throw new HttpError(404, '绑定申请不存在');
  if (request.status !== 'pending') throw new HttpError(409, '该申请已审核，不能重复处理');
  const reviewedAt = nowISO();
  const updated = run(
    "UPDATE member_binding_requests SET status=?,review_note=?,reviewed_by=?,reviewed_at=? WHERE id=? AND status='pending'",
    decision, note, admin.username, reviewedAt, request.id
  );
  if (!Number(updated.changes)) throw new HttpError(409, '该申请已被其他管理员处理');
  M.logAction(request.member_id, decision === 'approved' ? 'Binding request approved' : 'Binding request rejected',
    note || `Reviewed by ${admin.username}`, ctx.ip);
  writeAudit(admin, 'binding_review', 'member_binding_request', `#${request.id} ${decision}`, ctx.ip);
  send(ctx.res, 200, { ok: true, status: decision, reviewed_at: reviewedAt });
}

function memberProfile(ctx) {
  const member = requireMember(ctx);
  const b = ctx.body || {};
  try {
    const nickname = String(b.nickname || '').trim();
    if (nickname.length < 1 || nickname.length > 24) throw new HttpError(400, 'Nickname must be 1-24 characters');
    run('UPDATE members SET nickname=? WHERE id=?', nickname, member.id);
    M.logAction(member.id, 'Profile updated', 'nickname set to ' + nickname, ctx.ip);
    recordVerifiedAnalyticsEvent(ctx, b.analytics, 'member_action', 'profile_update', 'success', member);
    send(ctx.res, 200, { ok: true, member: { ...M.publicMember(get('SELECT * FROM members WHERE id=?', member.id)), code: M.memberCode(member.id) } });
  } catch (error) {
    if (error.status && error.status < 500) recordVerifiedAnalyticsEvent(ctx, b.analytics, 'member_action', 'profile_update', 'failure', member);
    throw error;
  }
}

function memberPassword(ctx) {
  const member = requireMember(ctx);
  const b = ctx.body || {};
  const token = (parseCookies(ctx.req)[M.MEMBER_COOKIE] || '');
  try {
    M.changePassword(member, b.oldPassword, b.newPassword, ctx.ip, token);
    recordVerifiedAnalyticsEvent(ctx, b.analytics, 'member_action', 'password_change', 'success', member);
    send(ctx.res, 200, { ok: true });
  } catch (error) {
    if (error.status && error.status < 500) recordVerifiedAnalyticsEvent(ctx, b.analytics, 'member_action', 'password_change', 'failure', member);
    throw error;
  }
}

function memberActivationRequest(ctx) {
  const member = requireMember(ctx);
  const b = ctx.body || {};
  let request;
  try {
    request = M.createActivationRequest(member.id, b, ctx.ip);
  } catch (error) {
    if (error.status && error.status < 500) recordVerifiedAnalyticsEvent(ctx, b.analytics, 'member_action', 'activation_request', 'failure', member);
    throw error;
  }
  recordVerifiedAnalyticsEvent(ctx, b.analytics, 'member_action', 'activation_request', 'success', member);
  writeAudit(null, 'activation_request', 'member', `${member.username} (#${member.id}) · ${request.category} · ${request.rating} · ${request.points} · TimeID ${request.cycle_id}`, ctx.ip);
  send(ctx.res, 200, { ok: true, request });
}

function listActivationRequestsAdmin(ctx) {
  requirePerm(ctx, 'members');
  const status = String(ctx.query.status || 'all');
  if (!['pending', 'approved', 'rejected', 'all'].includes(status)) throw new HttpError(400, '申请状态筛选无效');
  const q = String(ctx.query.q || '').trim().slice(0, 100);
  const where = [];
  const params = [];
  if (status !== 'all') { where.push('r.status=?'); params.push(status); }
  if (q) {
    where.push('(m.username LIKE ? OR m.nickname LIKE ? OR CAST(r.id AS TEXT)=?)');
    params.push(`%${q}%`, `%${q}%`, q);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const items = all(
    `SELECT r.id,r.member_id,r.category,r.rating,r.detail,r.points,r.status,r.review_note,r.reviewed_by,
      r.created_at,r.reviewed_at,r.cycle_id,r.unit_points,r.bonus_percent,r.bonus_points,m.username,m.nickname
     FROM activation_requests r JOIN members m ON m.id=r.member_id ${clause}
     ORDER BY r.id DESC LIMIT 200`,
    ...params
  ).map((request) => ({
    ...request,
    ratings: M.parseActivationRatings(request.rating),
    reward_points: request.cycle_id === null
      ? (request.status === 'approved' ? request.points : 0)
      : Number(request.points) + Number(request.bonus_points || 0)
  }));
  writeAudit(ctx.admin, 'view', 'activation_requests', `Listed ${items.length} requests; status=${status}`, ctx.ip);
  send(ctx.res, 200, { ok: true, items, permissions: { write: can(ctx.admin, 'members', 'write') } });
}

function listMemberSuccessEvents(ctx) {
  requirePerm(ctx, 'members');
  const items = all('SELECT id,event_type,public_label,created_at,expires_at,created_by FROM member_success_events ORDER BY id DESC LIMIT 200');
  send(ctx.res, 200, { ok: true, items, permissions: { write: can(ctx.admin, 'members', 'write') } });
}

function createMemberSuccessEvent(ctx) {
  const admin = requirePerm(ctx, 'members', 'write');
  const body = ctx.body || {};
  const eventType = String(body.eventType || '');
  const publicLabel = String(body.publicLabel || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!['matched', 'married'].includes(eventType)) throw new HttpError(400, '喜讯类型无效');
  if (!publicLabel || publicLabel.length > 60) throw new HttpError(400, '匿名展示称呼需为 1-60 个字符');
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(publicLabel) || /\+?\d[\d\s().-]{7,}\d/.test(publicLabel)) {
    throw new HttpError(400, '请勿在公开展示内容中填写邮箱或电话号码');
  }
  if (body.consentConfirmed !== true) throw new HttpError(400, '请确认该喜讯真实且相关人员同意公开');
  const createdAt = nowISO();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const result = run(
    'INSERT INTO member_success_events(event_type,public_label,created_at,expires_at,created_by) VALUES(?,?,?,?,?)',
    eventType, publicLabel, createdAt, expiresAt, admin.username
  );
  writeAudit(admin, 'create', 'member_success_event', `#${Number(result.lastInsertRowid)} ${eventType}`, ctx.ip);
  send(ctx.res, 200, { ok: true, id: Number(result.lastInsertRowid) });
}

function deleteMemberSuccessEvent(ctx, id) {
  const admin = requirePerm(ctx, 'members', 'write');
  const event = get('SELECT id,event_type,public_label FROM member_success_events WHERE id=?', Number(id));
  if (!event) throw new HttpError(404, '喜讯记录不存在');
  run('DELETE FROM member_success_events WHERE id=?', event.id);
  writeAudit(admin, 'delete', 'member_success_event', `#${event.id} ${event.event_type}`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function publicHappyNews(ctx) {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const todayStart = today.toISOString();
  const now = nowISO();
  const joined = Number(get("SELECT COUNT(*) AS count FROM members WHERE created_at>=? AND COALESCE(note,'') NOT LIKE 'Demo member:%'", todayStart).count);
  const settled = Number(get(
    "SELECT COUNT(*) AS count FROM activation_requests WHERE cycle_id IS NOT NULL AND status='approved' AND reviewed_at>=?",
    todayStart
  ).count);
  const events = all(
    'SELECT event_type,public_label,created_at FROM member_success_events WHERE expires_at>? ORDER BY id DESC LIMIT 100',
    now
  );
  const items = [];
  if (joined > 0) items.push(`${joined} new member${joined === 1 ? '' : 's'} joined today`);
  if (settled > 0) items.push(`${settled} activation reward round${settled === 1 ? '' : 's'} settled today`);
  for (const event of events) {
    items.push(event.event_type === 'married'
      ? `Wedding celebration: ${event.public_label}`
      : `Successful match: ${event.public_label}`);
  }
  send(ctx.res, 200, { ok: true, items });
}

/* --------------------------- 会员：后台管理 --------------------------- */

function listMembers(ctx) {
  requirePerm(ctx, 'members');
  const q = ctx.query;
  let sql = 'SELECT id, username, nickname, avatar_url, level, points, status, note, created_at, last_login_at FROM members WHERE 1=1';
  const params = [];
  if (q.status === '0' || q.status === '1') { sql += ' AND status=?'; params.push(Number(q.status)); }
  if (q.q) { sql += ' AND (username LIKE ? OR nickname LIKE ?)'; params.push(`%${q.q}%`, `%${q.q}%`); }
  sql += ' ORDER BY id DESC';
  const rows = all(sql, ...params).map((m) => ({ ...m, code: M.memberCode(m.id) }));
  const stats = get('SELECT COUNT(*) AS total, COALESCE(SUM(points),0) AS points FROM members');
  send(ctx.res, 200, { ok: true, items: rows, summary: { total: stats.total, points: stats.points }, permissions: { write: can(ctx.admin, 'members', 'write') } });
}

function listMemberSessions(ctx, id) {
  requirePerm(ctx, 'sessions');
  const member = get('SELECT id,username FROM members WHERE id=?', Number(id));
  if (!member) throw new HttpError(404, '会员不存在');
  const currentToken = parseCookies(ctx.req)[M.MEMBER_COOKIE] || '';
  const currentHash = currentToken ? tokenHash(currentToken) : '';
  const items = all(
    'SELECT session_id,created_at,expires_at,ip,ua,token_hash FROM member_sessions WHERE member_id=? AND expires_at>? ORDER BY created_at DESC LIMIT 100',
    member.id, Date.now()
  ).map((session) => ({
    session_id: session.session_id,
    created_at: session.created_at,
    expires_at: Number(session.expires_at),
    ip: session.ip || '',
    user_agent: session.ua || '',
    is_current: Boolean(currentHash && currentHash === session.token_hash)
  }));
  send(ctx.res, 200, { ok: true, member: { id: member.id, username: member.username }, items });
}

function revokeMemberSession(ctx, id, sessionId) {
  const admin = requirePerm(ctx, 'sessions', 'write');
  if (!/^[a-f0-9-]{36}$/i.test(sessionId)) throw new HttpError(400, '会话标识无效');
  const member = get('SELECT id,username FROM members WHERE id=?', Number(id));
  if (!member) throw new HttpError(404, '会员不存在');
  const session = get('SELECT session_id FROM member_sessions WHERE member_id=? AND session_id=?', member.id, sessionId);
  if (!session) throw new HttpError(404, '会话不存在或已失效');
  run('DELETE FROM member_sessions WHERE member_id=? AND session_id=?', member.id, sessionId);
  M.logAction(member.id, 'Session revoked', 'session revoked by admin ' + admin.username, ctx.ip);
  writeAudit(admin, 'revoke_session', 'member', `${member.username} (#${member.id}) session ${sessionId}`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function listVisitors(ctx) {
  requirePerm(ctx, 'visitors');
  const search = String(ctx.query.q || '').trim().slice(0, 100);
  const page = Math.max(1, Math.min(10000, Number(ctx.query.page) || 1));
  const limit = Math.max(1, Math.min(100, Number(ctx.query.limit) || 50));
  const where = [];
  const params = [];
  if (search) {
    const pattern = `%${search}%`;
    where.push('(v.ip LIKE ? OR v.path LIKE ? OR v.device_type LIKE ? OR v.os LIKE ? OR v.browser LIKE ? OR m.username LIKE ? OR m.nickname LIKE ?)');
    params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(get(
    `SELECT COUNT(*) AS count FROM visitor_logs v LEFT JOIN members m ON m.id=v.member_id ${clause}`,
    ...params
  ).count);
  const allowedCountries = allowedGeoCountries();
  const items = all(
    `SELECT v.id,v.ip,v.country_code,v.country_name,v.path,v.device_type,v.os,v.browser,v.member_id,v.created_at,m.username,m.nickname
     FROM visitor_logs v LEFT JOIN members m ON m.id=v.member_id ${clause}
     ORDER BY v.id DESC LIMIT ? OFFSET ?`,
    ...params, limit, (page - 1) * limit
  ).map((item) => {
    const location = item.country_code ? { code: item.country_code, name: item.country_name || item.country_code } : GeoIP.lookup(item.ip);
    return {
      ...item,
      country_code: location ? location.code : '',
      country_name: location ? location.name : '',
      outside_allowlist: countryIsOutsideAllowlist(location && location.code, allowedCountries)
    };
  });
  send(ctx.res, 200, { ok: true, items, total, page, limit, pages: Math.ceil(total / limit) });
}

/* --------------------------- privacy-conscious site analytics --------------------------- */

const analyticsAttempts = new Map();
let lastAnalyticsCleanupAt = 0;
const ANALYTICS_EVENT_TYPES = new Set([
  'page_view', 'heartbeat', 'click', 'form_submit', 'member_action'
]);
const CLIENT_ANALYTICS_EVENT_TYPES = new Set(['page_view', 'heartbeat', 'click']);

function analyticsDevice(userAgent) {
  const ua = String(userAgent || '');
  const deviceType = /ipad|tablet|kindle|silk|playbook/i.test(ua) ||
    (/android/i.test(ua) && !/mobile/i.test(ua))
    ? 'Tablet'
    : /mobile|iphone|ipod|android/i.test(ua) ? 'Mobile' : ua ? 'Desktop' : 'Unknown';
  const os = /windows nt/i.test(ua) ? 'Windows'
    : /iphone|ipad|ipod/i.test(ua) ? 'iOS'
      : /android/i.test(ua) ? 'Android'
        : /mac os x|macintosh/i.test(ua) ? 'macOS'
          : /cros/i.test(ua) ? 'Chrome OS'
            : /linux/i.test(ua) ? 'Linux' : 'Unknown';
  const browser = /edg\//i.test(ua) ? 'Edge'
    : /opr\//i.test(ua) || /opera/i.test(ua) ? 'Opera'
      : /firefox|fxios/i.test(ua) ? 'Firefox'
        : /samsungbrowser/i.test(ua) ? 'Samsung Internet'
          : /chrome|crios/i.test(ua) ? 'Chrome'
            : /safari/i.test(ua) ? 'Safari' : 'Unknown';
  return { deviceType, os, browser };
}

function analyticsPath(value) {
  let parsed;
  try { parsed = new URL(String(value || '/'), 'http://site.local'); } catch (_) {
    throw new HttpError(400, '页面路径无效');
  }
  if (parsed.origin !== 'http://site.local' || parsed.pathname.startsWith('/api/') ||
      parsed.pathname === '/admin' || parsed.pathname.startsWith('/admin/')) {
    throw new HttpError(400, '页面路径无效');
  }
  return parsed.pathname.slice(0, 300) || '/';
}

function analyticsReferrer(req) {
  try {
    const referrer = new URL(String(req.headers.referer || ''));
    return referrer.origin.slice(0, 300);
  } catch (_) {
    return '';
  }
}

function analyticsLabel(type, value) {
  let label = String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (type === 'click') {
    label = label.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
      .replace(/\+?\d[\d\s().-]{7,}\d/g, '[number]');
  }
  return label.slice(0, 120);
}

function createAnalyticsAlert(visitorId, sessionId, rule, severity, description) {
  const recent = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const recentAlert = rule === 'non_whitelisted_country'
    ? get('SELECT id FROM security_alerts WHERE visitor_id=? AND rule=? AND created_at>=? LIMIT 1', visitorId, rule, recent)
    : get("SELECT id FROM security_alerts WHERE visitor_id=? AND rule=? AND status='open' AND created_at>=? LIMIT 1",
      visitorId, rule, recent);
  if (recentAlert) return;
  const title = rule === 'login_failures' ? '登录失败次数异常'
    : rule === 'non_whitelisted_country' ? '访问来源国家不在白名单'
      : '访问行为频率异常';
  const createdAt = nowISO();
  const created = tx(() => {
    const alert = run(
      'INSERT INTO security_alerts(visitor_id,session_id,rule,severity,description,status,created_at) VALUES(?,?,?,?,?,?,?)',
      visitorId, sessionId, rule, severity, description, 'open', createdAt
    );
    const notification = run(
      'INSERT INTO admin_notifications(category,title,body,alert_id,status,created_at) VALUES(?,?,?,?,?,?)',
      'security', title, description, Number(alert.lastInsertRowid), 'unread', createdAt
    );
    return { notificationId: Number(notification.lastInsertRowid) };
  });
  publishAdminEvent('notification', {
    id: created.notificationId,
    category: 'security',
    title,
    body: rule === 'non_whitelisted_country'
      ? '国家白名单规则已触发；来源详情仅对访问记录授权管理员显示，请人工核查。'
      : description,
    created_at: createdAt
  });
}

function listAdminNotifications(ctx) {
  requirePerm(ctx, 'notifications');
  const limit = Math.max(1, Math.min(100, Number(ctx.query.limit) || 50));
  const status = ctx.query.status === 'read' ? 'read' : ctx.query.status === 'all' ? '' : 'unread';
  const showIp = can(ctx.admin, 'visitors');
  const allowedCountries = allowedGeoCountries();
  const clause = status ? 'WHERE n.status=?' : '';
  const params = status ? [status, limit] : [limit];
  const items = all(
    `SELECT n.id,n.category,n.title,n.body,n.alert_id,n.status,n.created_at,n.read_at,
      s.ip,s.country_code,s.country_name,a.rule
     FROM admin_notifications n LEFT JOIN security_alerts a ON a.id=n.alert_id
     LEFT JOIN analytics_sessions s ON s.session_id=a.session_id ${clause}
     ORDER BY n.id DESC LIMIT ?`,
    ...params
  ).map((item) => {
    if (!showIp) return {
      ...item,
      body: item.rule === 'non_whitelisted_country'
        ? '访问来源国家未列入白名单；具体来源仅对访问记录授权管理员显示，请人工核查。'
        : item.body,
      ip: '', country_code: '', country_name: '', outside_allowlist: false
    };
    const location = item.country_code ? { code: item.country_code, name: item.country_name || item.country_code } : GeoIP.lookup(item.ip);
    return {
      ...item,
      country_code: location ? location.code : '',
      country_name: location ? location.name : '',
      outside_allowlist: countryIsOutsideAllowlist(location && location.code, allowedCountries)
    };
  });
  const unreadCount = Number(get("SELECT COUNT(*) AS count FROM admin_notifications WHERE status='unread'").count);
  send(ctx.res, 200, { ok: true, items, unreadCount, permissions: { write: can(ctx.admin, 'notifications', 'write') } });
}

function markAdminNotificationRead(ctx, id) {
  const admin = requirePerm(ctx, 'notifications', 'write');
  const notification = get('SELECT id,status FROM admin_notifications WHERE id=?', Number(id));
  if (!notification) throw new HttpError(404, '通知不存在');
  if (notification.status !== 'read') {
    run("UPDATE admin_notifications SET status='read',read_at=? WHERE id=?", nowISO(), notification.id);
    writeAudit(admin, 'notification_read', 'admin_notification', `#${notification.id}`, ctx.ip);
  }
  send(ctx.res, 200, { ok: true });
}

function markAllAdminNotificationsRead(ctx) {
  const admin = requirePerm(ctx, 'notifications', 'write');
  const now = nowISO();
  const result = run("UPDATE admin_notifications SET status='read',read_at=? WHERE status='unread'", now);
  if (Number(result.changes)) writeAudit(admin, 'notifications_read', 'admin_notification', `${result.changes} marked read`, ctx.ip);
  send(ctx.res, 200, { ok: true, count: Number(result.changes) });
}

function recordVerifiedAnalyticsEvent(ctx, identity, eventType, label, outcome, member) {
  if (!['member_action', 'form_submit'].includes(eventType)) return;
  const visitorId = String(identity && identity.visitorId || '');
  const sessionId = String(identity && identity.sessionId || '');
  if (!/^[a-f0-9-]{36}$/i.test(visitorId) || !/^[a-f0-9-]{36}$/i.test(sessionId)) return;
  let page;
  try { page = analyticsPath(identity.path); } catch (error) {
    console.warn('[analytics] ignored invalid event context', error.message);
    return;
  }
  try {
    const timestamp = nowISO();
    const memberId = member ? member.id : null;
    const device = analyticsDevice(ctx.req.headers['user-agent']);
    const ip = String(ctx.ip || '').slice(0, 100);
    const country = GeoIP.lookup(ip) || { code: '', name: '' };
    const outsideAllowlist = countryIsOutsideAllowlist(country.code);
    run(
      `INSERT INTO analytics_sessions(session_id,visitor_id,member_id,ip,country_code,country_name,current_path,referrer,device_type,os,browser,first_seen,last_seen,page_started_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(session_id) DO UPDATE SET
         visitor_id=excluded.visitor_id,
         member_id=COALESCE(excluded.member_id,analytics_sessions.member_id),
         ip=excluded.ip,country_code=excluded.country_code,country_name=excluded.country_name,
         current_path=excluded.current_path,referrer=CASE WHEN excluded.referrer<>'' THEN excluded.referrer ELSE analytics_sessions.referrer END,
         device_type=excluded.device_type,os=excluded.os,browser=excluded.browser,last_seen=excluded.last_seen,
         page_started_at=excluded.page_started_at`,
      sessionId, visitorId, memberId, ip, country.code, country.name, page, analyticsReferrer(ctx.req),
      device.deviceType, device.os, device.browser,
      timestamp, timestamp, timestamp
    );
    run(
      `INSERT INTO analytics_events(visitor_id,session_id,member_id,event_type,page,label,outcome,created_at)
       VALUES(?,?,?,?,?,?,?,?)`,
      visitorId, sessionId, memberId, eventType, page, label, outcome, timestamp
    );
    publishAdminEvent('analytics', { eventType, visitorId, createdAt: timestamp });
    if (eventType === 'member_action' && label === 'login' && outcome === 'failure') {
      const failures = Number(get(
        `SELECT COUNT(*) AS count FROM analytics_events
         WHERE visitor_id=? AND event_type='member_action' AND label='login' AND outcome='failure' AND created_at>=?`,
        visitorId, new Date(Date.now() - 10 * 60 * 1000).toISOString()
      ).count);
      if (failures >= 5) {
        createAnalyticsAlert(visitorId, sessionId, 'login_failures', 'high',
          `${failures} 次登录失败 / 10 分钟；请人工核查，不据此自动封禁。`);
      }
    }
    if (outsideAllowlist) {
      createAnalyticsAlert(visitorId, sessionId, 'non_whitelisted_country', 'medium',
        `访问来源国家为 ${country.name}（${country.code}），不在管理员设置的国家白名单中；请人工核查，不自动拦截。`);
    }
  } catch (error) {
    console.error('[analytics] failed to record verified analytics event', error);
  }
}

function cleanupAnalyticsData(now) {
  if (now - lastAnalyticsCleanupAt < 6 * 60 * 60 * 1000) return;
  const eventsBefore = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
  const alertsBefore = new Date(now - 180 * 24 * 60 * 60 * 1000).toISOString();
  run('DELETE FROM analytics_events WHERE created_at<?', eventsBefore);
  run('DELETE FROM analytics_sessions WHERE last_seen<?', eventsBefore);
  run(
    `DELETE FROM admin_notifications WHERE created_at<? AND (
       status='read' OR alert_id IN (
         SELECT id FROM security_alerts WHERE status='resolved' AND resolved_at<?
       )
     )`,
    alertsBefore, alertsBefore
  );
  run("DELETE FROM security_alerts WHERE status='resolved' AND resolved_at<?", alertsBefore);
  lastAnalyticsCleanupAt = now;
}

function ingestAnalyticsEvent(ctx) {
  const body = ctx.body || {};
  const visitorId = String(body.visitorId || '');
  const sessionId = String(body.sessionId || '');
  if (!/^[a-f0-9-]{36}$/i.test(visitorId) || !/^[a-f0-9-]{36}$/i.test(sessionId)) {
    throw new HttpError(400, '访客会话标识无效');
  }
  const type = String(body.type || '');
  if (!CLIENT_ANALYTICS_EVENT_TYPES.has(type)) throw new HttpError(400, '事件类型无效');

  const ipKey = String(ctx.ip || 'unknown');
  const now = Date.now();
  cleanupAnalyticsData(now);
  const attempt = analyticsAttempts.get(ipKey) || { count: 0, startedAt: now };
  if (now - attempt.startedAt >= 60 * 1000) {
    analyticsAttempts.set(ipKey, { count: 1, startedAt: now });
  } else {
    attempt.count += 1;
    analyticsAttempts.set(ipKey, attempt);
    if (attempt.count > 240) throw new HttpError(429, '事件提交过于频繁');
  }
  if (analyticsAttempts.size > 10000) {
    for (const [key, value] of analyticsAttempts) {
      if (now - value.startedAt > 60 * 1000) analyticsAttempts.delete(key);
    }
  }

  const page = analyticsPath(body.path);
  const label = analyticsLabel(type, body.label);
  const outcome = '';
  const member = M.getMemberFromReq(ctx.req);
  const memberId = member ? member.id : null;
  const device = analyticsDevice(ctx.req.headers['user-agent']);
  const referrer = analyticsReferrer(ctx.req);
  const ip = String(ctx.ip || '').slice(0, 100);
  const country = GeoIP.lookup(ip) || { code: '', name: '' };
  const outsideAllowlist = countryIsOutsideAllowlist(country.code);
  const timestamp = nowISO();
  run(
    `INSERT INTO analytics_sessions(session_id,visitor_id,member_id,ip,country_code,country_name,current_path,referrer,device_type,os,browser,first_seen,last_seen,page_started_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(session_id) DO UPDATE SET
       visitor_id=excluded.visitor_id,
       member_id=COALESCE(excluded.member_id,analytics_sessions.member_id),
       ip=excluded.ip,country_code=excluded.country_code,country_name=excluded.country_name,
       current_path=CASE WHEN ?='page_view' THEN excluded.current_path ELSE analytics_sessions.current_path END,
       referrer=CASE WHEN excluded.referrer<>'' THEN excluded.referrer ELSE analytics_sessions.referrer END,
       device_type=excluded.device_type,os=excluded.os,browser=excluded.browser,last_seen=excluded.last_seen,
       page_started_at=CASE WHEN ?='page_view' THEN excluded.page_started_at ELSE analytics_sessions.page_started_at END`,
    sessionId, visitorId, memberId, ip, country.code, country.name, page, referrer, device.deviceType, device.os, device.browser,
    timestamp, timestamp, timestamp, type, type
  );

  if (type !== 'heartbeat') {
    run(
      'INSERT INTO analytics_events(visitor_id,session_id,member_id,event_type,page,label,outcome,created_at) VALUES(?,?,?,?,?,?,?,?)',
      visitorId, sessionId, memberId, type, page, label, outcome, timestamp
    );
    publishAdminEvent('analytics', { eventType: type, visitorId, createdAt: timestamp });
    const burstCount = Number(get(
      'SELECT COUNT(*) AS count FROM analytics_events WHERE visitor_id=? AND created_at>=?',
      visitorId, new Date(now - 60 * 1000).toISOString()
    ).count);
    if (burstCount >= 80) {
      createAnalyticsAlert(visitorId, sessionId, 'event_burst', burstCount >= 150 ? 'high' : 'medium',
        `${burstCount} 个行为事件 / 1 分钟；请人工核查访问模式。`);
    }
    if (outsideAllowlist) {
      createAnalyticsAlert(visitorId, sessionId, 'non_whitelisted_country', 'medium',
        `访问来源国家为 ${country.name}（${country.code}），不在管理员设置的国家白名单中；请人工核查，不自动拦截。`);
    }
  }
  send(ctx.res, 202, { ok: true });
}

function analyticsOverview(ctx) {
  requirePerm(ctx, 'analytics');
  const since = new Date(Date.now() - 90 * 1000).toISOString();
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const todayStart = today.toISOString();
  const yesterdayStart = new Date(today.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const active = get('SELECT COUNT(*) AS count, COUNT(DISTINCT visitor_id) AS visitors FROM analytics_sessions WHERE last_seen>=?', since);
  const pageviews = get("SELECT COUNT(*) AS count FROM analytics_events WHERE event_type='page_view' AND created_at>=?", todayStart);
  const visitorsToday = get('SELECT COUNT(DISTINCT visitor_id) AS count FROM analytics_events WHERE created_at>=?', todayStart);
  const registrationsToday = get(
    `SELECT COUNT(DISTINCT visitor_id) AS count FROM analytics_events
     WHERE event_type='member_action' AND label='registration' AND outcome='success' AND created_at>=?`,
    todayStart
  );
  const visitorsYesterday = get(
    'SELECT COUNT(DISTINCT visitor_id) AS count FROM analytics_events WHERE created_at>=? AND created_at<?',
    yesterdayStart, todayStart
  );
  const returningVisitors = get(
    `SELECT COUNT(DISTINCT current_day.visitor_id) AS count FROM analytics_events current_day
     WHERE current_day.created_at>=? AND EXISTS (
       SELECT 1 FROM analytics_events previous_day
       WHERE previous_day.visitor_id=current_day.visitor_id
         AND previous_day.created_at>=? AND previous_day.created_at<?
     )`,
    todayStart, yesterdayStart, todayStart
  );
  const openAlerts = get("SELECT COUNT(*) AS count FROM security_alerts WHERE status='open'");
  const topPages = all(
    `SELECT page,COUNT(*) AS count FROM analytics_events
     WHERE event_type='page_view' AND created_at>=? GROUP BY page ORDER BY count DESC LIMIT 8`,
    todayStart
  );
  const devices = all(
    'SELECT device_type AS name,COUNT(DISTINCT visitor_id) AS count FROM analytics_sessions WHERE last_seen>=? GROUP BY device_type ORDER BY count DESC',
    dayAgo
  );
  const browsers = all(
    'SELECT browser AS name,COUNT(DISTINCT visitor_id) AS count FROM analytics_sessions WHERE last_seen>=? GROUP BY browser ORDER BY count DESC',
    dayAgo
  );
  const sources = all(
    `SELECT CASE WHEN referrer='' THEN '直接访问' ELSE referrer END AS name,
      COUNT(DISTINCT visitor_id) AS count FROM analytics_sessions
     WHERE last_seen>=? GROUP BY name ORDER BY count DESC LIMIT 10`,
    dayAgo
  );
  const trend = all(
    `SELECT strftime('%Y-%m-%d %H:00',created_at) AS hour,
      SUM(CASE WHEN event_type='page_view' THEN 1 ELSE 0 END) AS pageviews,
      COUNT(DISTINCT visitor_id) AS visitors
     FROM analytics_events WHERE created_at>=? GROUP BY hour ORDER BY hour`,
    dayAgo
  );
  send(ctx.res, 200, {
    ok: true,
    summary: {
      onlineSessions: Number(active.count),
      onlineVisitors: Number(active.visitors),
      pageviewsToday: Number(pageviews.count),
      visitorsToday: Number(visitorsToday.count),
      registrationRate: Number(visitorsToday.count)
        ? Math.round(Number(registrationsToday.count) * 1000 / Number(visitorsToday.count)) / 10
        : 0,
      returningRate: Number(visitorsYesterday.count)
        ? Math.round(Number(returningVisitors.count) * 1000 / Number(visitorsYesterday.count)) / 10
        : 0,
      openAlerts: Number(openAlerts.count)
    },
    topPages,
    devices,
    browsers,
    sources,
    trend
  });
}

function analyticsCohorts(ctx) {
  requirePerm(ctx, 'analytics');
  const now = Date.now();
  const utcToday = new Date(now);
  utcToday.setUTCHours(0, 0, 0, 0);
  const dailySince = new Date(now - 29 * 24 * 60 * 60 * 1000).toISOString();
  const retentionSince = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
  const daily = all(
    `SELECT date(created_at) AS day,
      COUNT(DISTINCT CASE WHEN event_type='page_view' THEN visitor_id END) AS visitors,
      COUNT(DISTINCT CASE WHEN event_type='form_submit' AND outcome='success' THEN visitor_id END) AS leads,
      COUNT(DISTINCT CASE WHEN event_type='member_action' AND label='registration' AND outcome='success' THEN visitor_id END) AS registrations
     FROM analytics_events WHERE created_at>=? GROUP BY date(created_at) ORDER BY day DESC`,
    dailySince
  ).map((row) => {
    const visitors = Number(row.visitors);
    const leads = Number(row.leads);
    const registrations = Number(row.registrations);
    return {
      ...row,
      visitors,
      leads,
      registrations,
      leadRate: visitors ? Math.round(leads * 1000 / visitors) / 10 : 0,
      registrationRate: visitors ? Math.round(registrations * 1000 / visitors) / 10 : 0
    };
  });
  const retention = all(
    `WITH days AS (
       SELECT DISTINCT visitor_id,date(created_at) AS active_day
       FROM analytics_events WHERE created_at>=?
     ), cohorts AS (
       SELECT visitor_id,MIN(active_day) AS cohort_day FROM days GROUP BY visitor_id
     )
     SELECT c.cohort_day AS day,COUNT(*) AS visitors,
       SUM(CASE WHEN EXISTS(
         SELECT 1 FROM days d WHERE d.visitor_id=c.visitor_id AND d.active_day=date(c.cohort_day,'+1 day')
       ) THEN 1 ELSE 0 END) AS day1Visitors,
       SUM(CASE WHEN EXISTS(
         SELECT 1 FROM days d WHERE d.visitor_id=c.visitor_id AND d.active_day=date(c.cohort_day,'+7 day')
       ) THEN 1 ELSE 0 END) AS day7Visitors
     FROM cohorts c WHERE c.cohort_day>=date(?) GROUP BY c.cohort_day ORDER BY c.cohort_day DESC LIMIT 30`,
    retentionSince, dailySince.slice(0, 10)
  ).map((row) => {
    const visitors = Number(row.visitors);
    const day1Visitors = Number(row.day1Visitors);
    const day7Visitors = Number(row.day7Visitors);
    const ageDays = Math.floor((utcToday.getTime() - Date.parse(`${row.day}T00:00:00.000Z`)) / (24 * 60 * 60 * 1000));
    return {
      ...row,
      visitors,
      day1Visitors,
      day7Visitors,
      day1Rate: ageDays >= 1 && visitors ? Math.round(day1Visitors * 1000 / visitors) / 10 : null,
      day7Rate: ageDays >= 7 && visitors ? Math.round(day7Visitors * 1000 / visitors) / 10 : null
    };
  });
  send(ctx.res, 200, { ok: true, daily, retention, windowDays: 30, retentionSourceDays: 90 });
}

function listOnlineVisitors(ctx) {
  requirePerm(ctx, 'analytics');
  const since = new Date(Date.now() - 90 * 1000).toISOString();
  const failuresSince = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const allowedCountries = allowedGeoCountries();
  const items = all(
    `SELECT s.session_id,s.visitor_id,s.member_id,s.current_path,s.referrer,s.device_type,s.os,s.browser,
      s.first_seen,s.last_seen,s.page_started_at,s.ip,s.country_code,s.country_name,m.username,m.nickname,
      (SELECT COUNT(*) FROM analytics_events e WHERE e.visitor_id=s.visitor_id
        AND e.event_type='member_action' AND e.label='login' AND e.outcome='failure' AND e.created_at>=?) AS login_failures,
      EXISTS(SELECT 1 FROM security_alerts a WHERE a.visitor_id=s.visitor_id
        AND a.rule='login_failures' AND a.status='open') AS login_alert,
      EXISTS(SELECT 1 FROM security_alerts a WHERE a.visitor_id=s.visitor_id
        AND a.rule='event_burst' AND a.status='open') AS event_alert,
      EXISTS(SELECT 1 FROM security_alerts a WHERE a.visitor_id=s.visitor_id
        AND a.rule='non_whitelisted_country' AND a.status='open') AS country_alert
     FROM analytics_sessions s LEFT JOIN members m ON m.id=s.member_id
     WHERE s.last_seen>=? ORDER BY s.last_seen DESC LIMIT 200`,
    failuresSince, since
  );
  send(ctx.res, 200, {
    ok: true,
    items: items.map((item) => {
      const failures = Number(item.login_failures);
      const location = item.country_code ? { code: item.country_code, name: item.country_name || item.country_code } : GeoIP.lookup(item.ip);
      const showIp = can(ctx.admin, 'visitors');
      const riskScore = Math.min(60, failures * 10) + (item.login_alert ? 30 : 0) + (item.event_alert ? 10 : 0) + (item.country_alert ? 20 : 0);
      return {
        ...item,
        ip: showIp ? item.ip : '',
        country_code: showIp && location ? location.code : '',
        country_name: showIp && location ? location.name : '',
        outside_allowlist: showIp && countryIsOutsideAllowlist(location && location.code, allowedCountries),
        risk_score: riskScore,
        risk_level: riskScore >= 60 ? 'high' : riskScore >= 20 ? 'medium' : 'low',
        risk_reasons: [
          failures ? `${failures} 次登录失败 / 10 分钟` : '',
          item.event_alert ? '访问行为频率异常，建议核查是否为自动化请求' : '',
          item.country_alert ? (showIp
            ? `访问来源国家 ${location ? location.name : '未知'} 不在白名单中`
            : '访问来源国家不在白名单中') : ''
        ].filter(Boolean),
        page_seconds: Math.max(0, Math.floor((Date.now() - Date.parse(item.page_started_at)) / 1000))
      };
    })
  });
}

function listAnalyticsEvents(ctx) {
  requirePerm(ctx, 'analytics');
  const pageNumber = Math.max(1, Math.min(10000, Number(ctx.query.page) || 1));
  const limit = Math.max(1, Math.min(100, Number(ctx.query.limit) || 50));
  const type = String(ctx.query.type || '');
  const where = [];
  const params = [];
  if (ANALYTICS_EVENT_TYPES.has(type) && type !== 'heartbeat') {
    where.push('e.event_type=?');
    params.push(type);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const allowedCountries = allowedGeoCountries();
  const total = Number(get(`SELECT COUNT(*) AS count FROM analytics_events e ${clause}`, ...params).count);
  const items = all(
    `SELECT e.id,e.visitor_id,e.session_id,e.member_id,e.event_type,e.page,e.label,e.outcome,e.created_at,
      s.ip,s.country_code,s.country_name,m.username,m.nickname
      FROM analytics_events e LEFT JOIN analytics_sessions s ON s.session_id=e.session_id
      LEFT JOIN members m ON m.id=e.member_id
      ${clause} ORDER BY e.id DESC LIMIT ? OFFSET ?`,
    ...params, limit, (pageNumber - 1) * limit
  ).map((item) => {
    if (!can(ctx.admin, 'visitors')) return {
      ...item,
      ip: '', country_code: '', country_name: '', outside_allowlist: false
    };
    const location = item.country_code ? { code: item.country_code, name: item.country_name || item.country_code } : GeoIP.lookup(item.ip);
    return {
      ...item,
      country_code: location ? location.code : '',
      country_name: location ? location.name : '',
      outside_allowlist: countryIsOutsideAllowlist(location && location.code, allowedCountries)
    };
  });
  send(ctx.res, 200, { ok: true, items, total, page: pageNumber, limit, pages: Math.ceil(total / limit) });
}

function visitorActivity(ctx, visitorId) {
  requirePerm(ctx, 'analytics');
  if (!/^[a-f0-9-]{36}$/i.test(visitorId)) throw new HttpError(400, '访客标识无效');
  const items = all(
    `SELECT e.event_type,e.page,e.label,e.outcome,e.created_at,e.session_id,m.username,m.nickname
     FROM analytics_events e LEFT JOIN members m ON m.id=e.member_id
     WHERE e.visitor_id=? ORDER BY e.id DESC LIMIT 200`,
    visitorId
  );
  send(ctx.res, 200, { ok: true, items });
}

function listSecurityAlerts(ctx) {
  requirePerm(ctx, 'analytics');
  const status = ctx.query.status === 'resolved' ? 'resolved' : 'open';
  const allowedCountries = allowedGeoCountries();
  const items = all(
    `SELECT a.id,a.visitor_id,a.session_id,a.rule,a.severity,a.description,a.status,a.created_at,a.resolved_at,
      s.ip,s.country_code,s.country_name,m.username,m.nickname FROM security_alerts a
      LEFT JOIN analytics_sessions s ON s.session_id=a.session_id
      LEFT JOIN members m ON m.id=s.member_id
      WHERE a.status=? ORDER BY a.id DESC LIMIT 200`,
    status
  ).map((item) => {
    if (!can(ctx.admin, 'visitors')) return {
      ...item,
      description: item.rule === 'non_whitelisted_country'
        ? '访问来源国家不在白名单中；具体来源仅对访问记录授权管理员显示。'
        : item.description,
      ip: '', country_code: '', country_name: '', outside_allowlist: false
    };
    const location = item.country_code ? { code: item.country_code, name: item.country_name || item.country_code } : GeoIP.lookup(item.ip);
    return {
      ...item,
      country_code: location ? location.code : '',
      country_name: location ? location.name : '',
      outside_allowlist: countryIsOutsideAllowlist(location && location.code, allowedCountries)
    };
  });
  send(ctx.res, 200, { ok: true, items, permissions: { write: can(ctx.admin, 'analytics', 'write'), showIp: can(ctx.admin, 'visitors') } });
}

function resolveSecurityAlert(ctx, id) {
  const admin = requirePerm(ctx, 'analytics', 'write');
  const alert = get('SELECT * FROM security_alerts WHERE id=?', Number(id));
  if (!alert) throw new HttpError(404, '风险告警不存在');
  if (alert.status === 'open') {
    run("UPDATE security_alerts SET status='resolved',resolved_at=? WHERE id=?", nowISO(), alert.id);
    writeAudit(admin, 'resolve', 'security_alert', `#${alert.id} ${alert.rule}`, ctx.ip);
  }
  send(ctx.res, 200, { ok: true });
}

function listInviteCodes(ctx) {
  const admin = requirePerm(ctx, 'members');
  const canWrite = can(admin, 'members', 'write');
  const items = all('SELECT id, code, created_by, created_at, used_by, used_at, revoked_at FROM invite_codes ORDER BY id DESC')
    .map((item) => ({
      ...item,
      code: canWrite ? item.code : `********${item.code.slice(-4)}`,
      status: item.revoked_at ? 'revoked' : item.used_at ? 'used' : 'available'
    }));
  send(ctx.res, 200, { ok: true, items, permissions: { write: canWrite } });
}

function createInviteCodes(ctx) {
  const admin = requirePerm(ctx, 'members', 'write');
  const count = Number((ctx.body || {}).count ?? 1);
  if (!Number.isInteger(count) || count < 1 || count > 50) {
    throw new HttpError(400, 'Generate between 1 and 50 invitation codes');
  }
  const createdAt = nowISO();
  const items = tx(() => {
    const created = [];
    for (let i = 0; i < count; i++) {
      let code;
      do { code = generateInviteCode(); } while (get('SELECT id FROM invite_codes WHERE code=?', code));
      const result = run('INSERT INTO invite_codes(code, created_by, created_at) VALUES(?,?,?)',
        code, admin.username, createdAt);
      created.push(get('SELECT id, code, created_by, created_at, used_by, used_at, revoked_at FROM invite_codes WHERE id=?',
        Number(result.lastInsertRowid)));
    }
    return created;
  });
  writeAudit(admin, 'create', 'invite_codes', `Issued ${items.length} invitation code(s)`, ctx.ip);
  send(ctx.res, 200, { ok: true, items });
}

function revokeInviteCode(ctx, id) {
  const admin = requirePerm(ctx, 'members', 'write');
  const invite = get('SELECT * FROM invite_codes WHERE id=?', Number(id));
  if (!invite) throw new HttpError(404, 'Invitation code not found');
  if (invite.used_at) throw new HttpError(409, 'A redeemed invitation code cannot be revoked');
  if (invite.revoked_at) throw new HttpError(409, 'This invitation code is already revoked');
  run('UPDATE invite_codes SET revoked_at=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL', nowISO(), invite.id);
  writeAudit(admin, 'revoke', 'invite_code', invite.code, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function getMemberDetail(ctx, id) {
  requirePerm(ctx, 'members');
  const member = get('SELECT * FROM members WHERE id=?', Number(id));
  if (!member) throw new HttpError(404, '会员不存在');
  send(ctx.res, 200, {
    ok: true,
    member: { ...member, password_hash: undefined, salt: undefined, code: M.memberCode(member.id) },
    points: M.listPoints(member.id, 100),
    actions: M.listActions(member.id, 100),
    activationRequests: M.listActivationRequests(member.id, 100)
  });
}

function createMember(ctx) {
  const admin = requirePerm(ctx, 'members', 'write');
  const b = ctx.body || {};
  const username = M.normalizeUsername(b.username);
  M.validatePassword(b.password);
  if (get('SELECT id FROM members WHERE username=?', username)) throw new HttpError(409, '该用户名已存在');
  const pwd = hashPassword(String(b.password));
  const t = nowISO();
  const r = run(
    `INSERT INTO members(username, password_hash, salt, nickname, avatar_url, level, points, status, note, created_at, register_ip)
     VALUES(?,?,?,?,?,?,0,?,?,?,?)`,
    username, pwd.hash, pwd.salt, String(b.nickname || username).trim().slice(0, 24), b.avatar_url || '',
    Number(b.level) || 1, Number(b.status) === 0 ? 0 : 1, String(b.note || '').slice(0, 200), t, ctx.ip
  );
  const id = Number(r.lastInsertRowid);
  M.logAction(id, 'Created', 'created by admin ' + admin.username, ctx.ip);
  const initial = Number(b.points) || 0;
  if (initial > 0) M.addPoints(id, initial, 'init', 'Initial credits set by admin', admin.username);
  writeAudit(admin, 'create', 'member', `${username} (#${id})`, ctx.ip);
  send(ctx.res, 200, { ok: true, id });
}

function updateMember(ctx, id) {
  const admin = requirePerm(ctx, 'members', 'write');
  const member = get('SELECT * FROM members WHERE id=?', Number(id));
  if (!member) throw new HttpError(404, '会员不存在');
  const b = ctx.body || {};
  const nickname = b.nickname !== undefined ? String(b.nickname).trim().slice(0, 24) : member.nickname;
  const level = b.level !== undefined ? Math.max(1, Math.min(99, Number(b.level) || 1)) : member.level;
  const status = b.status !== undefined ? (Number(b.status) ? 1 : 0) : member.status;
  const note = b.note !== undefined ? String(b.note).slice(0, 200) : member.note;
  const avatar = b.avatar_url !== undefined ? String(b.avatar_url).slice(0, 500) : member.avatar_url;
  run('UPDATE members SET nickname=?, level=?, status=?, note=?, avatar_url=? WHERE id=?', nickname, level, status, note, avatar, member.id);
  if (status === 0 && member.status === 1) {
    run('DELETE FROM member_sessions WHERE member_id=?', member.id);
    M.logAction(member.id, 'Account disabled', 'disabled by admin ' + admin.username, ctx.ip);
  } else if (status === 1 && member.status === 0) {
    M.logAction(member.id, 'Account enabled', 'enabled by admin ' + admin.username, ctx.ip);
  } else {
    M.logAction(member.id, 'Profile updated', 'updated by admin ' + admin.username, ctx.ip);
  }
  writeAudit(admin, 'update', 'member', `${member.username} (#${member.id})`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function adjustMemberPoints(ctx, id) {
  const admin = requirePerm(ctx, 'members', 'write');
  const b = ctx.body || {};
  const member = get('SELECT * FROM members WHERE id=?', Number(id));
  if (!member) throw new HttpError(404, '会员不存在');
  const delta = Math.trunc(Number(b.delta));
  if (!Number.isFinite(delta) || delta === 0) throw new HttpError(400, 'Enter a non-zero whole number of credits');
  const out = M.addPoints(member.id, delta, 'admin', String(b.note || '').trim() || 'Adjusted by admin', admin.username);
  M.logAction(member.id, 'Credits adjusted', `${delta > 0 ? '+' : ''}${delta} → balance ${out.balance} (by ${admin.username})`, ctx.ip);
  writeAudit(admin, 'points', 'member', `${member.username} ${delta > 0 ? '+' : ''}${delta} → ${out.balance}`, ctx.ip);
  send(ctx.res, 200, { ok: true, balance: out.balance });
}

function reviewMemberActivation(ctx, memberId, requestId) {
  const admin = requirePerm(ctx, 'members', 'write');
  const b = ctx.body || {};
  const decision = String(b.decision || '');
  const out = M.reviewActivationRequest(
    Number(memberId), Number(requestId), decision, b.reviewNote, admin.username, ctx.ip
  );
  writeAudit(admin, 'activation_review', 'member', `request #${out.id} ${out.status}`, ctx.ip);
  send(ctx.res, 200, { ok: true, request: out });
}

function resetMemberPassword(ctx, id) {
  const admin = requirePerm(ctx, 'members', 'write');
  const member = get('SELECT * FROM members WHERE id=?', Number(id));
  if (!member) throw new HttpError(404, '会员不存在');
  const pwd = String((ctx.body || {}).password || '');
  M.validatePassword(pwd);
  const h = hashPassword(pwd);
  run('UPDATE members SET password_hash=?, salt=? WHERE id=?', h.hash, h.salt, member.id);
  run('DELETE FROM member_sessions WHERE member_id=?', member.id);
  M.logAction(member.id, 'Password reset', 'reset by admin ' + admin.username, ctx.ip);
  writeAudit(admin, 'reset_password', 'member', `${member.username} (#${member.id})`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function deleteMember(ctx, id) {
  const admin = requirePerm(ctx, 'members', 'write');
  const member = get('SELECT * FROM members WHERE id=?', Number(id));
  if (!member) throw new HttpError(404, '会员不存在');
  tx(() => {
    run('DELETE FROM member_sessions WHERE member_id=?', member.id);
    run('DELETE FROM point_logs WHERE member_id=?', member.id);
    run('DELETE FROM member_logs WHERE member_id=?', member.id);
    run('DELETE FROM activation_requests WHERE member_id=?', member.id);
    run('DELETE FROM member_binding_requests WHERE member_id=?', member.id);
    run('DELETE FROM members WHERE id=?', member.id);
  });
  writeAudit(admin, 'delete', 'member', `${member.username} (#${member.id})`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

function publishOverview(ctx) {
  requirePerm(ctx, 'publish');
  const pending = all("SELECT id, title, slug, status, updated_at FROM pages WHERE published_blocks IS NULL OR published_blocks <> blocks OR status='draft' ORDER BY updated_at DESC");
  const history = all("SELECT r.id, r.kind, r.note, r.username, r.created_at, p.title, p.slug FROM revisions r LEFT JOIN pages p ON p.id=r.page_id ORDER BY r.id DESC LIMIT 60");
  const last = get("SELECT MAX(published_at) AS t FROM pages");
  send(ctx.res, 200, { ok: true, pending, history, last_published_at: last ? last.t : null });
}

/* --------------------------- 设备信息查看 --------------------------- */

const DEVICE_INFO_CAP_STATUSES = new Set(['未开发', '已预留', '已接入', '可测试', '已识别', '已获取', '未发现', '执行失败', '待审核']);
const DEVICE_INFO_SOURCE_TYPES = new Set(['真实数据', '模拟数据', '识别摘要']);
const DEVICE_INFO_SENSITIVITIES = new Set(['低', '中', '高', '极高']);
const DEVICE_INFO_RISKS = new Set(['低', '中', '高']);

function categoryByCode(code) {
  return DEVICE_INFO_CATEGORIES.find((c) => c.code === code) || null;
}

function listDevices(ctx) {
  requirePerm(ctx, 'device_info');
  const q = ctx.query;
  const page = Math.max(1, Math.min(10000, Number(q.page) || 1));
  const limit = Math.max(1, Math.min(100, Number(q.limit) || 20));
  const where = [];
  const params = [];
  if (q.q) {
    const p = `%${String(q.q).trim().slice(0, 100)}%`;
    where.push('(md.device_name LIKE ? OR md.device_uid LIKE ? OR md.auth_scope LIKE ? OR COALESCE(m.username,\'\') LIKE ?)');
    params.push(p, p, p, p);
  }
  if (q.online_status) { where.push('md.online_status=?'); params.push(q.online_status); }
  if (q.auth_scope) { where.push('md.auth_scope LIKE ?'); params.push(`%${String(q.auth_scope).trim().slice(0, 100)}%`); }
  if (q.member_id) { where.push('md.member_id=?'); params.push(Number(q.member_id)); }
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = Number(get(`SELECT COUNT(*) AS count FROM managed_devices md ${clause}`, ...params).count);
  const items = all(
    `SELECT md.id, md.device_uid, md.device_name, md.os_info, md.client_type, md.member_id, m.username AS member_name,
      md.ip_address, md.online_status, md.auth_scope, md.last_seen_at, md.created_at,
      (SELECT COUNT(*) FROM device_info_records r WHERE r.device_id = md.id AND r.sub_type <> '能力配置') AS total_records,
      (SELECT COUNT(*) FROM device_info_records r WHERE r.device_id = md.id AND r.sub_type <> '能力配置' AND r.review_status = '待审核') AS pending_review,
      (SELECT COUNT(*) FROM device_info_records r WHERE r.device_id = md.id AND r.sub_type <> '能力配置' AND r.capability_status = '已获取') AS acquired_count
     FROM managed_devices md LEFT JOIN members m ON m.id = md.member_id
     ${clause}
     ORDER BY md.online_status DESC, md.last_seen_at DESC, md.id DESC
     LIMIT ? OFFSET ?`,
    ...params, limit, (page - 1) * limit
  );
  send(ctx.res, 200, { ok: true, items, total, page, limit, pages: Math.ceil(total / limit) });
}

function getDeviceTree(ctx, deviceId) {
  requirePerm(ctx, 'device_info');
  const device = get('SELECT * FROM managed_devices WHERE id=?', Number(deviceId));
  if (!device) throw new HttpError(404, '设备不存在');
  const tree = [];
  for (const cat of DEVICE_INFO_CATEGORIES) {
    const config = get(`SELECT capability_status FROM device_info_records WHERE device_id=? AND category_code=? AND sub_type='能力配置' ORDER BY id DESC LIMIT 1`, deviceId, cat.code);
    const records = all(`SELECT id, capability_status, data_source_type, review_status FROM device_info_records WHERE device_id=? AND category_code=? AND sub_type <> '能力配置' ORDER BY id DESC`, deviceId, cat.code);
    let status, count;
    if (config) {
      status = config.capability_status;
      count = records.length;
    } else if (records.length) {
      const acquired = records.find((r) => r.capability_status === '已获取');
      status = acquired ? acquired.capability_status : records[0].capability_status;
      count = records.length;
    } else {
      status = '未开发';
      count = 0;
    }
    const pending = records.filter((r) => r.review_status === '待审核').length;
    tree.push({
      category_code: cat.code,
      category_name: cat.name,
      capability_status: status,
      data_source_type: records.length ? records[0].data_source_type : '模拟数据',
      count,
      pending_review: pending
    });
  }
  send(ctx.res, 200, { ok: true, device, tree });
}

function listRecords(ctx) {
  requirePerm(ctx, 'device_info');
  const q = ctx.query;
  const page = Math.max(1, Math.min(10000, Number(q.page) || 1));
  const limit = Math.max(1, Math.min(100, Number(q.limit) || 50));
  const where = [];
  const params = [];
  if (q.device_id) { where.push('r.device_id=?'); params.push(Number(q.device_id)); }
  if (q.category_code) { where.push('r.category_code=?'); params.push(q.category_code); }
  if (q.capability_status) { where.push('r.capability_status=?'); params.push(q.capability_status); }
  if (q.review_status) { where.push('r.review_status=?'); params.push(q.review_status); }
  if (q.data_source_type) { where.push('r.data_source_type=?'); params.push(q.data_source_type); }
  where.push("r.sub_type <> '能力配置'");
  const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = Number(get(`SELECT COUNT(*) AS count FROM device_info_records r ${clause}`, ...params).count);
  const items = all(
    `SELECT r.id, r.device_id, r.category_code, r.category_name, r.sub_type, r.capability_status, r.data_source_type,
      r.data_source_name, r.summary_title, r.detail_payload, r.evidence_id, r.report_ref, r.auth_basis, r.task_ref,
      r.sensitivity_level, r.risk_level, r.is_stored, r.storage_location, r.retention_until, r.review_status,
      r.reviewer_id, r.review_note, r.reviewed_at, r.collected_at, r.created_at,
      md.device_name, md.device_uid, m.username AS member_name
     FROM device_info_records r
     JOIN managed_devices md ON md.id = r.device_id
     LEFT JOIN members m ON m.id = md.member_id
     ${clause}
     ORDER BY r.id DESC
     LIMIT ? OFFSET ?`,
    ...params, limit, (page - 1) * limit
  );
  send(ctx.res, 200, { ok: true, items, total, page, limit, pages: Math.ceil(total / limit) });
}

function getRecord(ctx, id) {
  requirePerm(ctx, 'device_info');
  const row = get(
    `SELECT r.id, r.device_id, r.category_code, r.category_name, r.sub_type, r.capability_status, r.data_source_type,
      r.data_source_name, r.summary_title, r.detail_payload, r.evidence_id, r.report_ref, r.auth_basis, r.task_ref,
      r.sensitivity_level, r.risk_level, r.is_stored, r.storage_location, r.retention_until, r.review_status,
      r.reviewer_id, r.review_note, r.reviewed_at, r.collected_at, r.created_at,
      md.device_name, md.device_uid, md.os_info, md.client_type, md.auth_scope, m.username AS member_name,
      a.username AS reviewer_name
     FROM device_info_records r
     JOIN managed_devices md ON md.id = r.device_id
     LEFT JOIN members m ON m.id = md.member_id
     LEFT JOIN admins a ON a.id = r.reviewer_id
     WHERE r.id=? AND r.sub_type <> '能力配置'`,
    Number(id)
  );
  if (!row) throw new HttpError(404, '记录不存在');
  let payload = {};
  try { payload = JSON.parse(row.detail_payload || '{}'); } catch (_) { payload = {}; }
  send(ctx.res, 200, { ok: true, item: { ...row, detail_payload: payload } });
}

function reviewRecord(ctx, id) {
  const admin = requirePerm(ctx, 'device_info', 'write');
  const b = ctx.body || {};
  const action = String(b.action || '');
  if (!['approve_retain', 'reject_retain'].includes(action)) throw new HttpError(400, '审核动作无效');
  const note = String(b.note || '').trim();
  if (note.length > 500) throw new HttpError(400, '审核备注不能超过 500 个字符');
  const record = get('SELECT * FROM device_info_records WHERE id=? AND sub_type<>\'能力配置\'', Number(id));
  if (!record) throw new HttpError(404, '记录不存在');
  if (record.review_status !== '待审核') throw new HttpError(409, '该记录已审核，不能重复处理');
  const reviewedAt = nowISO();
  const nextReview = action === 'approve_retain' ? '允许留存' : '拒绝留存';
  const sets = [];
  const params = [];
  sets.push('review_status=?', 'reviewer_id=?', 'reviewed_at=?', 'review_note=?');
  params.push(nextReview, admin.id, reviewedAt, note);
  if (action === 'approve_retain') {
    const retentionDays = Math.max(0, Math.trunc(Number(b.retention_days || 0)));
    const until = retentionDays > 0 ? new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString() : null;
    sets.push('is_stored=?', 'retention_until=?');
    params.push(1, until);
  } else {
    sets.push('detail_payload=?', 'is_stored=?', 'retention_until=NULL');
    params.push('{}', 0);
  }
  run(`UPDATE device_info_records SET ${sets.join(', ')} WHERE id=?`, ...params, Number(id));
  writeAudit(admin, action === 'approve_retain' ? 'approve_retain' : 'reject_retain', 'device_info_record',
    `#${record.id} ${record.category_code} ${record.summary_title || ''} → ${nextReview} · ${deviceName(record)}`, ctx.ip);
  send(ctx.res, 200, { ok: true, review_status: nextReview, reviewed_at: reviewedAt });
}

function deviceName(record) {
  return record.device_uid || ('#' + record.device_id);
}

function createRecord(ctx) {
  const admin = requirePerm(ctx, 'device_info', 'write');
  const b = ctx.body || {};
  const deviceId = Number(b.device_id);
  if (!deviceId) throw new HttpError(400, '缺少 device_id');
  const device = get('SELECT * FROM managed_devices WHERE id=?', deviceId);
  if (!device) throw new HttpError(404, '设备不存在');
  const categoryCode = String(b.category_code || '').trim();
  const cat = categoryByCode(categoryCode);
  if (!cat) throw new HttpError(400, '分类代码无效');
  const capabilityStatus = String(b.capability_status || '已识别');
  if (!DEVICE_INFO_CAP_STATUSES.has(capabilityStatus)) throw new HttpError(400, '能力状态无效');
  const dataSourceType = String(b.data_source_type || '模拟数据');
  if (!DEVICE_INFO_SOURCE_TYPES.has(dataSourceType)) throw new HttpError(400, '数据来源类型无效');
  const sensitivityLevel = String(b.sensitivity_level || '低');
  if (!DEVICE_INFO_SENSITIVITIES.has(sensitivityLevel)) throw new HttpError(400, '敏感程度无效');
  const riskLevel = String(b.risk_level || '低');
  if (!DEVICE_INFO_RISKS.has(riskLevel)) throw new HttpError(400, '风险等级无效');
  const t = nowISO();
  const detailPayload = b.detail_payload !== undefined ? JSON.stringify(b.detail_payload) : '{}';
  const r = run(
    `INSERT INTO device_info_records(device_id, category_code, category_name, sub_type, capability_status, data_source_type, data_source_name, summary_title, detail_payload, evidence_id, report_ref, auth_basis, task_ref, sensitivity_level, risk_level, is_stored, storage_location, retention_until, review_status, collected_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    deviceId, categoryCode, cat.name, String(b.sub_type || cat.name + ' 子项'), capabilityStatus, dataSourceType,
    String(b.data_source_name || '授权测试任务上报'), String(b.summary_title || cat.name), detailPayload,
    String(b.evidence_id || ''), String(b.report_ref || ''), String(b.auth_basis || '授权测试任务上报'), String(b.task_ref || ''),
    sensitivityLevel, riskLevel, 0, String(b.storage_location || ''), null, '待审核', null, t, t
  );
  writeAudit(admin, 'create', 'device_info_record', `#${Number(r.lastInsertRowid)} ${categoryCode} ${device.device_uid}`, ctx.ip);
  send(ctx.res, 200, { ok: true, id: Number(r.lastInsertRowid) });
}

function setCapabilities(ctx) {
  const admin = requirePerm(ctx, 'device_info', 'write');
  const b = ctx.body || {};
  const deviceId = Number(b.device_id);
  if (!deviceId) throw new HttpError(400, '缺少 device_id');
  const device = get('SELECT * FROM managed_devices WHERE id=?', deviceId);
  if (!device) throw new HttpError(404, '设备不存在');
  const categoryCode = String(b.category_code || '').trim();
  const cat = categoryByCode(categoryCode);
  if (!cat) throw new HttpError(400, '分类代码无效');
  const capabilityStatus = String(b.capability_status || '');
  if (!DEVICE_INFO_CAP_STATUSES.has(capabilityStatus)) throw new HttpError(400, '能力状态无效');
  const t = nowISO();
  const existing = get("SELECT id FROM device_info_records WHERE device_id=? AND category_code=? AND sub_type='能力配置'", deviceId, categoryCode);
  if (existing) {
    run("UPDATE device_info_records SET capability_status=?, data_source_name=?, summary_title=?, collected_at=? WHERE id=?",
      capabilityStatus, String(b.data_source_name || '管理员配置'), '能力配置 · ' + cat.name, t, existing.id);
  } else {
    run(
      `       INSERT INTO device_info_records(device_id, category_code, category_name, sub_type, capability_status, data_source_type, data_source_name, summary_title, detail_payload, review_status, collected_at, created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      deviceId, categoryCode, cat.name, '能力配置', capabilityStatus, '模拟数据', String(b.data_source_name || '管理员配置'),
      '能力配置 · ' + cat.name, '{}', '待审核', t, t
    );
  }
  writeAudit(admin, 'update', 'device_info_capability', `${device.device_uid} ${categoryCode} → ${capabilityStatus}`, ctx.ip);
  send(ctx.res, 200, { ok: true });
}

const routes = [];
function on(method, pattern, handler) { routes.push({ method, pattern, handler }); }

on('POST', /^\/api\/auth\/login$/, (c) => handleLogin(c));
on('POST', /^\/api\/auth\/logout$/, (c) => handleLogout(c));
on('GET', /^\/api\/auth\/me$/, (c) => {
  if (!c.admin) throw new HttpError(401, '未登录');
  const { permissions_json: _permissionsJson, ...publicAdmin } = c.admin;
  const permissions = permissionsFor(c.admin);
  const allSettings = getSettings();
  send(c.res, 200, {
    ok: true,
    admin: publicAdmin,
    permissions,
    modules: MODULES.filter((module) => permissions.read.includes(module.key)),
    settings: can(c.admin, 'settings') ? allSettings : { site_name: allSettings.site_name }
  });
});
on('POST', /^\/api\/auth\/password$/, (c) => changeOwnPassword(c));

on('GET', /^\/api\/stats$/, (c) => stats(c));
on('GET', /^\/api\/audit$/, (c) => listAudit(c));
on('POST', /^\/api\/analytics\/events$/, (c) => ingestAnalyticsEvent(c));
on('GET', /^\/api\/public\/happy-news$/, (c) => publicHappyNews(c));
on('GET', /^\/api\/admin\/analytics\/overview$/, (c) => analyticsOverview(c));
on('GET', /^\/api\/admin\/analytics\/cohorts$/, (c) => analyticsCohorts(c));
on('GET', /^\/api\/admin\/analytics\/events$/, (c) => listAnalyticsEvents(c));
on('GET', /^\/api\/admin\/visitors\/online$/, (c) => listOnlineVisitors(c));
on('GET', /^\/api\/admin\/security\/alerts$/, (c) => listSecurityAlerts(c));
on('POST', /^\/api\/admin\/security\/alerts\/(\d+)\/resolve$/, (c, id) => resolveSecurityAlert(c, id));
on('GET', /^\/api\/admin\/notifications\/stream$/, (c) => notificationStream(c));
on('GET', /^\/api\/admin\/notifications$/, (c) => listAdminNotifications(c));
on('POST', /^\/api\/admin\/notifications\/read-all$/, (c) => markAllAdminNotificationsRead(c));
on('POST', /^\/api\/admin\/notifications\/(\d+)\/read$/, (c, id) => markAdminNotificationRead(c, id));

on('GET', /^\/api\/pages$/, (c) => listPages(c));
on('POST', /^\/api\/pages$/, (c) => createPage(c));
on('GET', /^\/api\/pages\/(\d+)$/, (c, id) => getPage(c, id));
on('PUT', /^\/api\/pages\/(\d+)$/, (c, id) => updatePage(c, id));
on('DELETE', /^\/api\/pages\/(\d+)$/, (c, id) => deletePage(c, id));
on('POST', /^\/api\/pages\/(\d+)\/publish$/, (c, id) => publishPage(c, id));
on('POST', /^\/api\/pages\/(\d+)\/offline$/, (c, id) => offlinePage(c, id));
on('POST', /^\/api\/pages\/(\d+)\/rollback$/, (c, id) => rollbackPage(c, id, (c.body || {}).revisionId));
on('POST', /^\/api\/pages\/(\d+)\/duplicate$/, (c, id) => duplicatePage(c, id));
on('POST', /^\/api\/publish\/all$/, (c) => publishAll(c));
on('GET', /^\/api\/publish\/overview$/, (c) => publishOverview(c));

for (const key of Object.keys(SIMPLE_MODULES)) {
  const h = moduleHandler(key);
  on('GET', new RegExp(`^/api/${key}$`), (c) => h.list(c));
  on('POST', new RegExp(`^/api/${key}$`), (c) => h.create(c));
  on('PUT', new RegExp(`^/api/${key}/(\\d+)$`), (c, id) => h.update(c, Number(id)));
  if (key !== 'media') {
    on('DELETE', new RegExp(`^/api/${key}/(\\d+)$`), (c, id) => h.remove(c, Number(id)));
  }
  on('POST', new RegExp(`^/api/${key}/(\\d+)/move$`), (c, id) => h.move(c, Number(id)));
}

on('POST', /^\/api\/upload$/, (c) => handleUpload(c));
on('POST', /^\/api\/downloads\/(windows|android)$/, (c, platform) => uploadDownloadPackage(c, platform));
on('DELETE', /^\/api\/downloads\/(windows|android)$/, (c, platform) => deleteDownloadPackage(c, platform));
on('DELETE', /^\/api\/media\/(\d+)$/, (c, id) => deleteMedia(c, id));

on('GET', /^\/api\/settings$/, (c) => {
  requirePerm(c, 'settings');
  send(c.res, 200, { ok: true, settings: getSettings(), geoip: GeoIP.getStatus() });
});
on('PUT', /^\/api\/settings$/, (c) => saveSettings(c));

on('GET', /^\/api\/admins$/, (c) => listAdmins(c));
on('POST', /^\/api\/admins$/, (c) => createAdmin(c));
on('PUT', /^\/api\/admins\/(\d+)$/, (c, id) => updateAdmin(c, id));
on('DELETE', /^\/api\/admins\/(\d+)$/, (c, id) => deleteAdmin(c, id));

on('GET', /^\/api\/submissions$/, (c) => listSubmissions(c));
on('POST', /^\/api\/submissions\/(\d+)\/read$/, (c, id) => markSubmission(c, id));
on('DELETE', /^\/api\/submissions\/(\d+)$/, (c, id) => deleteSubmission(c, id));
on('POST', /^\/api\/leads$/, (c) => submitLead(c));

// 会员前台自助
on('GET', /^\/api\/member\/registration-captcha$/, (c) => memberRegistrationCaptcha(c));
on('POST', /^\/api\/member\/register$/, (c) => memberRegister(c));
on('POST', /^\/api\/member\/login$/, (c) => memberLogin(c));
on('POST', /^\/api\/member\/logout$/, (c) => memberLogout(c));
on('GET', /^\/api\/member\/me$/, (c) => memberMe(c));
on('POST', /^\/api\/member\/profile$/, (c) => memberProfile(c));
on('POST', /^\/api\/member\/password$/, (c) => memberPassword(c));
on('POST', /^\/api\/member\/activation-requests$/, (c) => memberActivationRequest(c));
on('POST', /^\/api\/member\/binding-requests$/, (c) => submitMemberBinding(c));

// 会员后台管理
on('GET', /^\/api\/member-bindings\/config$/, (c) => getMemberBindingConfig(c));
on('PUT', /^\/api\/member-bindings\/config$/, (c) => saveMemberBindingConfig(c));
on('GET', /^\/api\/member-bindings$/, (c) => listMemberBindingRequests(c));
on('GET', /^\/api\/member-bindings\/(\d+)$/, (c, id) => getMemberBindingRequest(c, id));
on('POST', /^\/api\/member-bindings\/(\d+)\/review$/, (c, id) => reviewMemberBindingRequest(c, id));
on('GET', /^\/api\/invites$/, (c) => listInviteCodes(c));
on('POST', /^\/api\/invites$/, (c) => createInviteCodes(c));
on('DELETE', /^\/api\/invites\/(\d+)$/, (c, id) => revokeInviteCode(c, id));
on('GET', /^\/api\/visitors\/([a-f0-9-]{36})\/activity$/, (c, visitorId) => visitorActivity(c, visitorId));
on('GET', /^\/api\/visitors$/, (c) => listVisitors(c));
on('GET', /^\/api\/members$/, (c) => listMembers(c));
on('GET', /^\/api\/activation-requests$/, (c) => listActivationRequestsAdmin(c));
on('GET', /^\/api\/member-success-events$/, (c) => listMemberSuccessEvents(c));
on('POST', /^\/api\/member-success-events$/, (c) => createMemberSuccessEvent(c));
on('DELETE', /^\/api\/member-success-events\/(\d+)$/, (c, id) => deleteMemberSuccessEvent(c, id));
on('POST', /^\/api\/members$/, (c) => createMember(c));
on('GET', /^\/api\/members\/(\d+)$/, (c, id) => getMemberDetail(c, id));
on('GET', /^\/api\/members\/(\d+)\/sessions$/, (c, id) => listMemberSessions(c, id));
on('POST', /^\/api\/members\/(\d+)\/sessions\/([a-f0-9-]{36})\/revoke$/, (c, id, sessionId) => revokeMemberSession(c, id, sessionId));
on('PUT', /^\/api\/members\/(\d+)$/, (c, id) => updateMember(c, id));
on('DELETE', /^\/api\/members\/(\d+)$/, (c, id) => deleteMember(c, id));
on('POST', /^\/api\/members\/(\d+)\/points$/, (c, id) => adjustMemberPoints(c, id));
on('POST', /^\/api\/members\/(\d+)\/activation-requests\/(\d+)\/review$/, (c, memberId, requestId) => reviewMemberActivation(c, memberId, requestId));
on('POST', /^\/api\/members\/(\d+)\/password$/, (c, id) => resetMemberPassword(c, id));

on('GET', /^\/api\/admin\/device-info\/devices$/, (c) => listDevices(c));
on('GET', /^\/api\/admin\/device-info\/devices\/(\d+)\/tree$/, (c, id) => getDeviceTree(c, id));
on('GET', /^\/api\/admin\/device-info\/records$/, (c) => listRecords(c));
on('GET', /^\/api\/admin\/device-info\/records\/(\d+)$/, (c, id) => getRecord(c, id));
on('POST', /^\/api\/admin\/device-info\/records\/(\d+)\/review$/, (c, id) => reviewRecord(c, id));
on('POST', /^\/api\/admin\/device-info\/records$/, (c) => createRecord(c));
on('PUT', /^\/api\/admin\/device-info\/capabilities$/, (c) => setCapabilities(c));

const MUTATING = new Set(['POST', 'PUT', 'DELETE', 'PATCH']);

async function handle(req, res, url, opts) {
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/')) return false;
  const ctx = {
    req, res, url, opts,
    query: Object.fromEntries(url.searchParams.entries()),
    admin: loadAdmin(req),
    ip: clientIp(req),
    uploadDir: opts.uploadDir,
    body: null
  };
  try {
    if (MUTATING.has(req.method)) {
      if (!/^\/api\/(?:leads|analytics\/events)$/.test(pathname)) {
        const xrw = String(req.headers['x-requested-with'] || '');
        if (xrw !== 'fetch') throw new HttpError(403, '缺少请求标识，请通过后台界面操作');
      }
      if (!/multipart\/form-data/i.test(String(req.headers['content-type'] || ''))) {
        ctx.body = await readJson(req);
      }
    }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.pattern.exec(pathname);
      if (!m) continue;
      await r.handler(ctx, ...m.slice(1));
      return true;
    }
    throw new HttpError(404, '接口不存在');
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[api]', req.method, pathname, err);
    if (!res.headersSent) send(res, status, { ok: false, error: err.message || '服务器错误' });
    return true;
  }
}

module.exports = { handle, HttpError, SESSION_TTL, closeNotificationStreams };