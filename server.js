'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const url = require('node:url');
const { init, get, getSettings, all, run, nowISO } = require('./lib/db');
const api = require('./lib/api');
const site = require('./lib/site');
const memberLib = require('./lib/member');
const geoip = require('./lib/geoip');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';

init(DATA_DIR);
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
geoip.initialize(DATA_DIR);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.apk': 'application/octet-stream',
  '.exe': 'application/octet-stream',
  '.msi': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function contentType(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

function httpsRedirectTarget(value) {
  try {
    const target = new URL(String(value || '').trim());
    if (target.protocol !== 'https:' || !target.hostname || target.username || target.password) return null;
    return target.href;
  } catch (_) {
    return null;
  }
}

function safeJoin(base, target) {
  const p = path.normalize(path.join(base, target));
  if (!p.startsWith(base)) return null;
  return p;
}

function sendFile(req, res, file, cache = 'public, max-age=3600') {
  let stat;
  try { stat = fs.statSync(file); } catch (_) { return false; }
  if (!stat.isFile()) return false;
  const type = contentType(file);
  const packageName = /^package-[a-z0-9-]+\.(?:apk|exe|msi)$/i.test(path.basename(file)) ? path.basename(file) : '';
  const packageHeaders = packageName ? {
    'Content-Disposition': `attachment; filename="${packageName}"`,
    'X-Content-Type-Options': 'nosniff'
  } : {};
  const range = req.headers.range;
  if (range && /^bytes=/.test(range)) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10) || 0;
    const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 4 * 1024 * 1024, stat.size - 1);
    if (start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return true;
    }
    res.writeHead(206, {
      'Content-Type': type,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Cache-Control': cache,
      ...packageHeaders
    });
    fs.createReadStream(file, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': cache,
    ...packageHeaders
  });
  fs.createReadStream(file).pipe(res);
  return true;
}

function sendHtml(res, html, status = 200) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}

function getAdminFromCookie(req) {
  const raw = req.headers.cookie || '';
  const m = /(?:^|;\s*)ylsid=([^;]+)/.exec(raw);
  if (!m) return null;
  const crypto = require('node:crypto');
  const { tokenHash } = require('./lib/auth');
  const row = get('SELECT * FROM sessions WHERE token_hash=?', tokenHash(decodeURIComponent(m[1])));
  if (!row || Number(row.expires_at) < Date.now()) return null;
  return get('SELECT id, username, role, display_name FROM admins WHERE id=? AND status=1', row.admin_id);
}

function identifyVisitorDevice(userAgent) {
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

function recordVisitorVisit(req, pathname, member) {
  if (req.method !== 'GET' || !String(req.headers.accept || '').includes('text/html')) return;
  const forwardedIp = req.headers['x-forwarded-for'];
  const ip = String(forwardedIp ? forwardedIp : req.socket.remoteAddress || '').split(',')[0].trim().slice(0, 100);
  const device = identifyVisitorDevice(req.headers['user-agent']);
  const country = geoip.lookup(ip) || { code: '', name: '' };
  run(
    'INSERT INTO visitor_logs(ip,country_code,country_name,path,device_type,os,browser,member_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    ip, country.code, country.name, pathname.slice(0, 500), device.deviceType, device.os, device.browser, member ? member.id : null, nowISO()
  );
}

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname;
  try { pathname = decodeURIComponent(parsed.pathname); } catch (_) { pathname = parsed.pathname; }

  try {
    if (pathname.startsWith('/api/')) {
      const handled = await api.handle(req, res, parsed, { uploadDir: UPLOAD_DIR, dataDir: DATA_DIR });
      if (handled) return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      const settings = getSettings();

      // uploads
      if (pathname.startsWith('/uploads/')) {
        const file = safeJoin(UPLOAD_DIR, pathname.replace('/uploads/', ''));
        if (file && sendFile(req, res, file, 'public, max-age=604800')) return;
        res.writeHead(404); res.end('Not found'); return;
      }

      // admin static assets (/admin/app.css, /admin/core.js, ...)
      if (pathname.startsWith('/admin/')) {
        const asset = safeJoin(path.join(PUBLIC_DIR, 'admin'), pathname.replace('/admin/', ''));
        if (asset && fs.existsSync(asset) && fs.statSync(asset).isFile()) {
          if (sendFile(req, res, asset, 'no-cache')) return;
        }
      }

      // admin SPA
      if (pathname === '/admin' || pathname.startsWith('/admin/')) {
        const file = path.join(PUBLIC_DIR, 'admin', 'index.html');
        if (sendFile(req, res, file, 'no-store')) return;
      }

      // static public
      if (['/site.css', '/site.js', '/member.css', '/member.js', '/analytics.js', '/news-ticker.js', '/favicon.svg'].includes(pathname)) {
        const file = path.join(PUBLIC_DIR, pathname.slice(1));
        if (sendFile(req, res, file, 'no-cache')) return;
      }
      if (pathname.startsWith('/assets/')) {
        const file = safeJoin(PUBLIC_DIR, pathname.slice(1));
        if (file && sendFile(req, res, file)) return;
      }

      if (pathname === '/robots.txt') {
        const domain = settings.domain || '';
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${domain}/sitemap.xml\n`);
        return;
      }

      if (pathname === '/sitemap.xml') {
        const domain = (settings.domain || '').replace(/\/$/, '');
        const pages = all("SELECT slug FROM pages WHERE status='published'");
        const urls = pages.map((p) => `  <url><loc>${domain}${p.slug === 'home' ? '/' : '/p/' + p.slug}</loc></url>`).join('\n');
        res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
        res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>`);
        return;
      }

      // draft preview (admin only)
      const preview = /^\/preview\/p\/(\d+)$/.exec(pathname);
      if (preview) {
        const admin = getAdminFromCookie(req);
        if (!admin) { res.writeHead(302, { Location: '/admin' }); res.end(); return; }
        const page = get('SELECT * FROM pages WHERE id=?', Number(preview[1]));
        if (!page) { sendHtml(res, site.render404(settings), 404); return; }
        const html = site.renderPage(page, settings, { draft: true })
          .replace('<body', '<body')
          .replace('<main id="main">', '<main id="main"><div class="preview-bar">草稿预览 · 仅管理员可见 · 修改需点击发布才会对外生效 <a href="/admin">返回后台</a></div>');
        sendHtml(res, html);
        return;
      }

      // ------- 会员前台四入口：首页 / 在线客服 / 直播间 / 我的 -------
      const member = memberLib.getMemberFromReq(req);
      recordVisitorVisit(req, pathname, member);

      if (pathname === '/member/login' || pathname === '/member/register') {
        if (member) { res.writeHead(302, { Location: '/account' }); res.end(); return; }
        sendHtml(res, site.renderMemberAuth(settings, pathname.endsWith('register') ? 'register' : 'login'));
        return;
      }

      if (pathname === '/account') {
        if (!member) { res.writeHead(302, { Location: '/member/login' }); res.end(); return; }
        sendHtml(res, site.renderAccount(member, settings));
        return;
      }

      if (pathname === '/support') {
        const supportTarget = httpsRedirectTarget(settings.support_url);
        if (supportTarget) {
          res.writeHead(302, { Location: supportTarget });
          res.end();
          return;
        }
        sendHtml(res, site.renderSupport(settings, member));
        return;
      }

      if (pathname === '/live') {
        const liveTarget = httpsRedirectTarget(settings.live_url);
        if (liveTarget) {
          res.writeHead(302, { Location: liveTarget });
          res.end();
          return;
        }
        sendHtml(res, site.renderLive(settings, member));
        return;
      }

      if (pathname === '/' || pathname === '/index.html') {
        const html = site.renderHome(settings);
        if (html) { sendHtml(res, html); return; }
        res.writeHead(302, { Location: '/admin' }); res.end(); return;
      }

      const pageMatch = /^\/p\/([^/]+)$/.exec(pathname);
      if (pageMatch) {
        const page = get("SELECT * FROM pages WHERE slug=? AND status='published'", pageMatch[1]);
        if (page) { sendHtml(res, site.renderPage(page, settings)); return; }
      }

      const colMatch = /^\/c\/([^/]+)$/.exec(pathname);
      if (colMatch) {
        const html = site.renderColumn(colMatch[1], settings);
        if (html) { sendHtml(res, html); return; }
      }

      sendHtml(res, site.render404(settings), 404);
      return;
    }

    res.writeHead(405, { Allow: 'GET, HEAD, POST, PUT, DELETE' });
    res.end();
  } catch (err) {
    console.error('[server]', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('服务器内部错误');
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[youjian] listening on http://${HOST}:${PORT}  (admin: /admin)`);
  console.log(`[youjian] data dir: ${DATA_DIR}`);
  settleActivationRounds();
  scheduleActivationRoundSettlement();
});

function settleActivationRounds() {
  try {
    const result = memberLib.settleDueActivationRounds();
    for (const request of result.settled) {
      console.info(`[activation-round] settled request #${request.id}, TimeID ${request.cycleId}, returned ${request.rewardPoints} points`);
    }
    for (const failure of result.failures) {
      console.error(`[activation-round] failed to settle request #${failure.id}`, failure.error);
    }
  } catch (error) {
    console.error('[activation-round] failed to process due requests', error);
  }
}

function scheduleActivationRoundSettlement() {
  const cycleMs = memberLib.ACTIVATION_CYCLE_MS;
  const delay = cycleMs - (Date.now() % cycleMs) + 10;
  setTimeout(() => {
    settleActivationRounds();
    scheduleActivationRoundSettlement();
  }, delay);
}

function shutdown() {
  api.closeNotificationStreams();
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);