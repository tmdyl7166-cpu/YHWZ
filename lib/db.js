'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword, PERMISSIONS } = require('./auth');

let db = null;
let DATA_DIR = null;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',
  permissions_json TEXT,
  display_name TEXT DEFAULT '',
  status INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  ip TEXT,
  ua TEXT
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS columns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  parent_id INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  seo_title TEXT DEFAULT '',
  seo_desc TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  column_id INTEGER,
  summary TEXT DEFAULT '',
  cover_url TEXT DEFAULT '',
  blocks TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'draft',
  is_home INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  seo_title TEXT DEFAULT '',
  seo_keywords TEXT DEFAULT '',
  seo_desc TEXT DEFAULT '',
  published_blocks TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  snapshot TEXT,
  note TEXT DEFAULT '',
  admin_id INTEGER,
  username TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS banners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT DEFAULT '',
  subtitle TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  link_url TEXT DEFAULT '',
  link_target TEXT DEFAULT '_self',
  position TEXT DEFAULT 'home',
  sort_order INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL DEFAULT 'image',
  title TEXT DEFAULT '',
  url TEXT NOT NULL,
  cover_url TEXT DEFAULT '',
  mime TEXT DEFAULT '',
  size INTEGER NOT NULL DEFAULT 0,
  width INTEGER DEFAULT 0,
  height INTEGER DEFAULT 0,
  duration REAL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  target TEXT DEFAULT '_self',
  position TEXT DEFAULT 'global',
  sort_order INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS components (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  config TEXT NOT NULL DEFAULT '{}',
  position TEXT DEFAULT 'global',
  sort_order INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS forms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  fields TEXT NOT NULL DEFAULT '[]',
  submit_text TEXT DEFAULT '提交',
  success_text TEXT DEFAULT '提交成功，我们会尽快与您联系。',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  form_id INTEGER NOT NULL,
  data TEXT NOT NULL,
  ip TEXT DEFAULT '',
  ua TEXT DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER,
  username TEXT DEFAULT '',
  action TEXT NOT NULL,
  target TEXT DEFAULT '',
  detail TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  nickname TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  level INTEGER NOT NULL DEFAULT 1,
  points INTEGER NOT NULL DEFAULT 0,
  status INTEGER NOT NULL DEFAULT 1,
  note TEXT DEFAULT '',
  created_at TEXT NOT NULL,
  last_login_at TEXT,
  last_login_ip TEXT,
  register_ip TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS member_sessions (
  token_hash TEXT PRIMARY KEY,
  session_id TEXT,
  member_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  ip TEXT,
  ua TEXT
);
CREATE TABLE IF NOT EXISTS invite_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  used_by INTEGER,
  used_at TEXT,
  revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS visitor_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL DEFAULT '',
  country_name TEXT NOT NULL DEFAULT '',
  path TEXT NOT NULL,
  device_type TEXT NOT NULL,
  os TEXT NOT NULL,
  browser TEXT NOT NULL,
  member_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS analytics_sessions (
  session_id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  member_id INTEGER,
  ip TEXT NOT NULL DEFAULT '',
  country_code TEXT NOT NULL DEFAULT '',
  country_name TEXT NOT NULL DEFAULT '',
  current_path TEXT NOT NULL DEFAULT '/',
  referrer TEXT NOT NULL DEFAULT '',
  device_type TEXT NOT NULL DEFAULT 'Unknown',
  os TEXT NOT NULL DEFAULT 'Unknown',
  browser TEXT NOT NULL DEFAULT 'Unknown',
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  page_started_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_sessions_last_seen ON analytics_sessions(last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_sessions_visitor ON analytics_sessions(visitor_id, last_seen DESC);
CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  member_id INTEGER,
  event_type TEXT NOT NULL,
  page TEXT NOT NULL DEFAULT '/',
  label TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_events_created ON analytics_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor ON analytics_events(visitor_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_session ON analytics_events(session_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_visitor_time ON analytics_events(visitor_id, created_at DESC);
CREATE TABLE IF NOT EXISTS security_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  rule TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'medium',
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_security_alerts_status ON security_alerts(status, id DESC);
CREATE INDEX IF NOT EXISTS idx_security_alerts_visitor_rule ON security_alerts(visitor_id, rule, status, created_at DESC);
CREATE TABLE IF NOT EXISTS admin_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  alert_id INTEGER UNIQUE,
  status TEXT NOT NULL DEFAULT 'unread',
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_status ON admin_notifications(status, id DESC);
CREATE TABLE IF NOT EXISTS point_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'adjust',
  note TEXT DEFAULT '',
  operator TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS member_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  detail TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS member_binding_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  fields_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_member_binding_status ON member_binding_requests(status, id DESC);
CREATE INDEX IF NOT EXISTS idx_member_binding_member ON member_binding_requests(member_id, id DESC);
CREATE TABLE IF NOT EXISTS activation_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL,
  category TEXT NOT NULL,
  rating TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  cycle_id INTEGER,
  unit_points INTEGER,
  bonus_percent INTEGER NOT NULL DEFAULT 0,
  bonus_points INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS member_success_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,
  public_label TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_member_success_events_expiry ON member_success_events(expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_pages_column ON pages(column_id);
CREATE INDEX IF NOT EXISTS idx_pages_slug ON pages(slug);
CREATE INDEX IF NOT EXISTS idx_revisions_page ON revisions(page_id);
CREATE INDEX IF NOT EXISTS idx_media_type ON media(type);
CREATE INDEX IF NOT EXISTS idx_submissions_form ON submissions(form_id);
CREATE INDEX IF NOT EXISTS idx_member_sessions ON member_sessions(member_id);
CREATE INDEX IF NOT EXISTS idx_visitor_logs_created ON visitor_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visitor_logs_member ON visitor_logs(member_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_point_logs_member ON point_logs(member_id);
CREATE INDEX IF NOT EXISTS idx_member_logs_member ON member_logs(member_id);
CREATE INDEX IF NOT EXISTS idx_activation_requests_member ON activation_requests(member_id, id DESC);

CREATE TABLE IF NOT EXISTS managed_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_uid TEXT UNIQUE NOT NULL,
  device_name TEXT NOT NULL DEFAULT '',
  os_info TEXT DEFAULT '',
  client_type TEXT DEFAULT '',
  member_id INTEGER,
  ip_address TEXT DEFAULT '',
  online_status TEXT NOT NULL DEFAULT 'offline',
  auth_scope TEXT DEFAULT '',
  last_seen_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_managed_devices_uid ON managed_devices(device_uid);
CREATE INDEX IF NOT EXISTS idx_managed_devices_member ON managed_devices(member_id);
CREATE INDEX IF NOT EXISTS idx_managed_devices_online ON managed_devices(online_status);

CREATE TABLE IF NOT EXISTS device_info_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id INTEGER NOT NULL,
  category_code TEXT NOT NULL DEFAULT '',
  category_name TEXT DEFAULT '',
  sub_type TEXT DEFAULT '',
  capability_status TEXT NOT NULL DEFAULT '未开发',
  data_source_type TEXT NOT NULL DEFAULT '模拟数据',
  data_source_name TEXT DEFAULT '',
  summary_title TEXT DEFAULT '',
  detail_payload TEXT NOT NULL DEFAULT '{}',
  evidence_id TEXT DEFAULT '',
  report_ref TEXT DEFAULT '',
  auth_basis TEXT DEFAULT '',
  task_ref TEXT DEFAULT '',
  sensitivity_level TEXT NOT NULL DEFAULT '低',
  risk_level TEXT NOT NULL DEFAULT '低',
  is_stored INTEGER NOT NULL DEFAULT 0,
  storage_location TEXT DEFAULT '',
  retention_until TEXT,
  review_status TEXT NOT NULL DEFAULT '待审核',
  reviewer_id INTEGER,
  review_note TEXT DEFAULT '',
  reviewed_at TEXT,
  collected_at TEXT,
  created_at TEXT NOT NULL DEFAULT '',
  FOREIGN KEY (device_id) REFERENCES managed_devices(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_device_info_records_device ON device_info_records(device_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_device_info_records_category ON device_info_records(device_id, category_code, id DESC);
CREATE INDEX IF NOT EXISTS idx_device_info_records_review ON device_info_records(review_status, id DESC);
CREATE INDEX IF NOT EXISTS idx_device_info_records_source ON device_info_records(data_source_type, id DESC);
`;

function nowISO() {
  return new Date().toISOString();
}

const DEVICE_INFO_CATEGORIES = [
  { code: 'media', name: '图片与媒体' },
  { code: 'contacts', name: '联系人信息' },
  { code: 'accounts', name: '账号与身份信息' },
  { code: 'credentials', name: '密钥与凭据' },
  { code: 'documents', name: '文件与文档' },
  { code: 'device_hardware', name: '设备信息' },
  { code: 'network', name: '网络信息' },
  { code: 'website', name: '网站信息' },
  { code: 'applications', name: '应用信息' },
  { code: 'security', name: '安全信息' },
  { code: 'system_runtime', name: '系统与运行信息' },
  { code: 'business_data', name: '业务资料' }
];

function init(dataDir) {
  DATA_DIR = dataDir;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
  db = new DatabaseSync(path.join(DATA_DIR, 'cms.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  const adminColumns = new Set(all('PRAGMA table_info(admins)').map((column) => column.name));
  if (!adminColumns.has('permissions_json')) db.exec('ALTER TABLE admins ADD COLUMN permissions_json TEXT');
  const visitorColumns = new Set(all('PRAGMA table_info(visitor_logs)').map((column) => column.name));
  if (!visitorColumns.has('country_code')) db.exec("ALTER TABLE visitor_logs ADD COLUMN country_code TEXT NOT NULL DEFAULT ''");
  if (!visitorColumns.has('country_name')) db.exec("ALTER TABLE visitor_logs ADD COLUMN country_name TEXT NOT NULL DEFAULT ''");
  const analyticsSessionColumns = new Set(all('PRAGMA table_info(analytics_sessions)').map((column) => column.name));
  if (!analyticsSessionColumns.has('ip')) db.exec("ALTER TABLE analytics_sessions ADD COLUMN ip TEXT NOT NULL DEFAULT ''");
  if (!analyticsSessionColumns.has('country_code')) db.exec("ALTER TABLE analytics_sessions ADD COLUMN country_code TEXT NOT NULL DEFAULT ''");
  if (!analyticsSessionColumns.has('country_name')) db.exec("ALTER TABLE analytics_sessions ADD COLUMN country_name TEXT NOT NULL DEFAULT ''");
  const activationColumns = new Set(all('PRAGMA table_info(activation_requests)').map((column) => column.name));
  if (!activationColumns.has('cycle_id')) db.exec('ALTER TABLE activation_requests ADD COLUMN cycle_id INTEGER');
  if (!activationColumns.has('unit_points')) db.exec('ALTER TABLE activation_requests ADD COLUMN unit_points INTEGER');
  if (!activationColumns.has('bonus_percent')) db.exec('ALTER TABLE activation_requests ADD COLUMN bonus_percent INTEGER NOT NULL DEFAULT 0');
  if (!activationColumns.has('bonus_points')) db.exec('ALTER TABLE activation_requests ADD COLUMN bonus_points INTEGER NOT NULL DEFAULT 0');
  const memberSessionColumns = new Set(all('PRAGMA table_info(member_sessions)').map((column) => column.name));
  if (!memberSessionColumns.has('session_id')) db.exec('ALTER TABLE member_sessions ADD COLUMN session_id TEXT');
  for (const session of all("SELECT token_hash FROM member_sessions WHERE session_id IS NULL OR session_id=''")) {
    run('UPDATE member_sessions SET session_id=? WHERE token_hash=?', crypto.randomUUID(), session.token_hash);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_member_sessions_session_id ON member_sessions(session_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_activation_requests_cycle ON activation_requests(status,cycle_id,id)');
  const deviceRecordColumns = new Set(all('PRAGMA table_info(device_info_records)').map((column) => column.name));
  if (!deviceRecordColumns.has('created_at')) db.exec("ALTER TABLE device_info_records ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
  ensureDefaults();
  const row = db.prepare('SELECT COUNT(*) AS c FROM admins').get();
  if (!row || row.c === 0) seed();
  migrateRuntimeSettings();
  migrateAboutPage();
  seedMembers();
  seedInitialInviteCodes();
  seedDeviceInfo();
  return db;
}

/* 新增设置项用 INSERT OR IGNORE，老库升级时自动补齐，不覆盖已有值 */
function ensureDefaults() {
  const defaults = {
    member_register_open: '1',
    member_welcome_points: '50',
    points_label: 'Credits',
    support_url: 'https://t.me/sanne1993',
    live_url: 'https://www.lemoncams.com/usa',
    member_notice: '',
    geoip_allowed_countries: '',
    activation_reward_tiers: JSON.stringify([
      { maxPoints: 100, minPercent: 20, maxPercent: 30 },
      { maxPoints: 500, minPercent: 30, maxPercent: 50 },
      { maxPoints: null, minPercent: 0, maxPercent: 0 }
    ])
  };
  for (const [k, v] of Object.entries(defaults)) {
    getDb().prepare('INSERT OR IGNORE INTO settings(key, value) VALUES(?, ?)').run(k, v);
  }
}

function migrateRuntimeSettings() {
  if (get("SELECT value FROM settings WHERE key='migration_runtime_links_rewards_v1'")) return;
  setSetting('support_url', 'https://t.me/sanne1993');
  setSetting('live_url', 'https://www.lemoncams.com/usa');
  if (!get("SELECT value FROM settings WHERE key='migration_activation_legacy_pending_v1'")) {
    run(
      "UPDATE activation_requests SET bonus_percent=100,bonus_points=points WHERE status='pending' AND cycle_id IS NOT NULL AND bonus_percent=0"
    );
    setSetting('migration_activation_legacy_pending_v1', '1');
  }
  const notice = get("SELECT value FROM settings WHERE key='member_notice'");
  if (notice) {
    const cleaned = String(notice.value || '')
      .replace('积分可用于购买聚会座位和会员时间。这些现金不可提现、转账或兑换现金。', '')
      .replace('Credits can be spent on meetup seats and membership time. They cannot be withdrawn, transferred or exchanged for cash.', '')
      .trim();
    if (cleaned !== notice.value) setSetting('member_notice', cleaned);
  }
  setSetting('migration_runtime_links_rewards_v1', '1');
}

function removeProductionHistory(html) {
  const source = String(html || '');
  const headings = [...source.matchAll(/<h([1-6])\b[^>]*>[\s\S]*?<\/h\1\s*>/gi)];
  let output = '';
  let cursor = 0;
  let changed = false;
  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i];
    const text = heading[0].replace(/<[^>]*>/g, '');
    if (!text.includes('制作人员历史')) continue;
    output += source.slice(cursor, heading.index);
    const level = Number(heading[1]);
    let next = i + 1;
    while (next < headings.length && Number(headings[next][1]) > level) next++;
    cursor = next < headings.length ? headings[next].index : source.length;
    i = next - 1;
    changed = true;
  }
  if (!changed) output = source;
  else output += source.slice(cursor);
  const withoutHistoryLabels = output.replace(/<(p|li)\b[^>]*>[\s\S]*?制作人员历史[\s\S]*?<\/\1\s*>/gi, '');
  return { value: withoutHistoryLabels, changed: changed || withoutHistoryLabels !== source };
}

function cleanAboutBlocks(value) {
  let blocks;
  try { blocks = JSON.parse(value || '[]'); } catch (_) { return { value, changed: false }; }
  if (!Array.isArray(blocks)) return { value, changed: false };
  let changed = false;
  const cleaned = blocks.flatMap((block) => {
    const props = block && block.props && typeof block.props === 'object' ? { ...block.props } : {};
    if (String(props.title || '').includes('制作人员历史')) {
      changed = true;
      return [];
    }
    if (typeof props.html === 'string') {
      const result = removeProductionHistory(props.html);
      if (result.changed) {
        props.html = result.value;
        changed = true;
      }
    }
    return [{ ...block, props }];
  });
  if (!JSON.stringify(cleaned).includes('https://ylclub.mystrikingly.com')) {
    const linkBlock = {
      id: 'blk_a_green_book',
      type: 'richText',
      props: { html: '<p><a href="https://ylclub.mystrikingly.com" target="_blank" rel="noopener noreferrer">Official Green Book</a></p>' }
    };
    const formIndex = cleaned.findIndex((block) => block.type === 'form');
    cleaned.splice(formIndex < 0 ? cleaned.length : formIndex, 0, linkBlock);
    changed = true;
  }
  return { value: JSON.stringify(cleaned), changed };
}

function migrateAboutPage() {
  const page = get("SELECT * FROM pages WHERE slug='about'");
  if (!page) return;
  const draft = cleanAboutBlocks(page.blocks);
  const published = cleanAboutBlocks(page.published_blocks || page.blocks);
  if (!draft.changed && !published.changed) return;
  const timestamp = nowISO();
  run(
    'UPDATE pages SET blocks=?,published_blocks=?,published_at=?,updated_at=? WHERE id=?',
    draft.value, published.value, timestamp, timestamp, page.id
  );
  run(
    'INSERT INTO revisions(page_id,kind,payload,note,admin_id,username,created_at) VALUES(?,?,?,?,?,?,?)',
    page.id, 'publish', published.value, 'Added official green book link and removed production history', null, 'system', timestamp
  );
}

function seedMembers() {
  const t = nowISO();
  const list = [
    { username: 'demo001', nickname: 'Mia', level: 2, points: 300, note: 'Demo member: meetup reward' },
    { username: 'demo002', nickname: 'Alex', level: 1, points: 120, note: 'Demo member: sign-up bonus' },
    { username: 'demo003', nickname: 'Olivia', level: 1, points: 100, note: 'Demo member account' },
    { username: 'demo004', nickname: 'Emma', level: 1, points: 100, note: 'Demo member account' },
    { username: 'demo005', nickname: 'Ava', level: 1, points: 100, note: 'Demo member account' },
    { username: 'demo006', nickname: 'Sophia', level: 1, points: 100, note: 'Demo member account' },
    { username: 'demo007', nickname: 'Isabella', level: 1, points: 100, note: 'Demo member account' },
    { username: 'demo008', nickname: 'Amelia', level: 1, points: 100, note: 'Demo member account' },
    { username: 'demo009', nickname: 'Mia2', level: 1, points: 100, note: 'Demo member account' },
    { username: 'demo010', nickname: 'Charlotte', level: 1, points: 100, note: 'Demo member account' },
    { username: 'demo011', nickname: 'Harper', level: 1, points: 100, note: 'Demo member account' }
  ];
  for (const m of list) {
    if (getDb().prepare('SELECT id FROM members WHERE username=?').get(m.username)) continue;
    const pwd = hashPassword('88888888');
    const r = run(
      `INSERT INTO members(username, password_hash, salt, nickname, avatar_url, level, points, status, note, created_at, register_ip)
       VALUES(?,?,?,?,?,?,?,1,?,?,?)`,
      m.username, pwd.hash, pwd.salt, m.nickname, '', m.level, m.points, m.note, t, '127.0.0.1'
    );
    const id = Number(r.lastInsertRowid);
    run('INSERT INTO point_logs(member_id, delta, balance_after, type, note, operator, created_at) VALUES(?,?,?,?,?,?,?)',
      id, m.points, m.points, 'seed', 'Initial demo credits', 'system', t);
    run('INSERT INTO member_logs(member_id, action, detail, ip, created_at) VALUES(?,?,?,?,?)',
      id, 'Sign up', 'demo account seeded', '127.0.0.1', t);
  }
}

function generateInviteCode() {
  const token = crypto.randomBytes(12).toString('hex').toUpperCase();
  return `YH-${token.slice(0, 8)}-${token.slice(8, 16)}-${token.slice(16)}`;
}

function seedInitialInviteCodes() {
  if (Number(getDb().prepare('SELECT COUNT(*) AS c FROM invite_codes').get().c) > 0) return;
  const createdAt = nowISO();
  for (let i = 0; i < 10; i++) {
    run('INSERT INTO invite_codes(code, created_by, created_at) VALUES(?,?,?)',
      generateInviteCode(), 'Initial setup', createdAt);
  }
}

function getDb() {
  if (!db) throw new Error('database not initialised');
  return db;
}

const all = (sql, ...params) => getDb().prepare(sql).all(...params);
const get = (sql, ...params) => getDb().prepare(sql).get(...params);
const run = (sql, ...params) => getDb().prepare(sql).run(...params);

function tx(fn) {
  getDb().exec('BEGIN');
  try {
    const out = fn();
    getDb().exec('COMMIT');
    return out;
  } catch (err) {
    try { getDb().exec('ROLLBACK'); } catch (_) { /* ignore */ }
    throw err;
  }
}

function setSetting(key, value) {
  run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, String(value ?? ''));
}

function getSettings() {
  const out = {};
  for (const r of all('SELECT key, value FROM settings')) out[r.key] = r.value;
  return out;
}

function writeAudit(admin, action, target, detail, ip) {
  run(
    'INSERT INTO audit(admin_id, username, action, target, detail, ip, created_at) VALUES(?,?,?,?,?,?,?)',
    admin ? admin.id : null,
    admin ? admin.username : 'system',
    action,
    target || '',
    detail ? String(detail).slice(0, 800) : '',
    ip || '',
    nowISO()
  );
}

/* ------------------------------------------------------------------ */
/* Seed data                                                           */
/* ------------------------------------------------------------------ */

function seedBlocksHome() {
  return [
    {
      id: 'blk_hero_1',
      type: 'hero',
      props: {
        title: 'Fewer introductions. Better ones.',
        subtitle: 'A members-only circle for women in Midtown Manhattan. Our advisors arrange a handful of considered introductions each month — no public profiles, no swiping, no audience.',
        image: '/uploads/seed/hero.jpg',
        overlay: 0.35,
        align: 'left',
        height: 'large',
        buttons: [
          { label: 'Explore the circle', url: '/p/meetups', target: '_self', variant: 'primary' },
          { label: 'How membership works', url: '/p/about', target: '_self', variant: 'ghost' }
        ]
      }
    },
    {
      id: 'blk_grid_1',
      type: 'grid',
      props: {
        title: 'Four ways in',
        subtitle: '',
        columns: 4,
        items: [
          { icon: 'user', title: 'Members', desc: 'Your credits and meetups', link: '/account', badge: 'You' },
          { icon: 'book', title: 'Gatherings', desc: 'Private tables and salons', link: '/p/meetups', badge: '' },
          { icon: 'chat', title: 'Support', desc: 'Ask us anything', link: '/support', badge: '' },
          { icon: 'live', title: 'Live', desc: 'Talks and hangouts', link: '/live', badge: '' }
        ]
      }
    },
    {
      id: 'blk_head_1',
      type: 'heading',
      props: { title: 'Coming up', subtitle: 'Small tables, real conversations.', align: 'left' }
    },
    {
      id: 'blk_cards_1',
      type: 'cards',
      props: {
        title: '',
        subtitle: '',
        columns: 3,
        items: [
          { image: '/uploads/seed/meet-1.jpg', title: 'Thursday salon', desc: 'Thu 6:30 pm · Club library · 6 seats', link: '/p/meetup-coffee', linkText: 'See details' },
          { image: '/uploads/seed/meet-2.jpg', title: 'Morning walk', desc: 'Sun 9:00 am · High Line · 8 seats', link: '/p/meetup-hike', linkText: 'See details' },
          { image: '/uploads/seed/about.jpg', title: 'Members’ evening', desc: 'Fri 7:00 pm · Members’ lounge · by invitation', link: '/p/meetups', linkText: 'See details' }
        ]
      }
    }
  ];
}

function seed() {
  const t = nowISO();
  const adminPwd = hashPassword('admin123456');
  run(
    'INSERT INTO admins(username, password_hash, salt, role, display_name, status, created_at) VALUES(?,?,?,?,?,1,?)',
    'admin', adminPwd.hash, adminPwd.salt, 'super', '超级管理员', t
  );
  const editorPwd = hashPassword('editor123456');
  run(
    'INSERT INTO admins(username, password_hash, salt, role, display_name, status, created_at) VALUES(?,?,?,?,?,1,?)',
    'editor', editorPwd.hash, editorPwd.salt, 'editor', '内容编辑', t
  );

  const settings = {
    site_name: 'PW Club',
    site_full_name: "Private Women's Club",
    site_slogan: 'A private circle for women who choose carefully',
    logo_text: 'PW Club',
    logo_url: '',
    seo_title: "PW Club — Private Women's Club",
    seo_keywords: 'private club, women only, introductions, curated matchmaking, new york',
    seo_description: "Private Women's Club is a members-only introduction circle for women in Midtown Manhattan. Few members, careful introductions, complete discretion.",
    domain: 'https://pwclub.nyc',
    footer_text: 'Quality over quantity. Every introduction, considered.',
    contact_phone: '',
    contact_email: '',
    contact_address: '35 West 44th Street, New York, NY 10036, United States',
    contact_modal_title: 'Speak with your private advisor',
    contact_modal_lead: 'Every introduction at PW Club is arranged by hand, by one of our private advisors. No algorithms, no public profiles, no browsing.',
    contact_modal_body: '<ul><li><strong>Exclusive privacy.</strong> Your profile is never published or indexed. Advisors hold it, and only share it with your written approval.</li><li><strong>Trusted connections.</strong> Every member is met in person before an introduction is offered, and every introduction is double-opt-in.</li><li><strong>High-quality matches.</strong> Members are matched on intent, pace and the life they are actually building — not on a swipe.</li><li><strong>Selected connections.</strong> Few introductions, chosen deliberately. You decide when, and how far, each one goes.</li></ul>',
    contact_modal_note: 'Join a club of like-minded women who value quality over quantity — where every connection is sincere, and every one of them matters.',
    contact_modal_link_label: 'Speak with a private advisor',
    contact_modal_link_url: '',
    icp: '',
    copyright: "© 2026 Private Women's Club",
    theme_color: '#8f6b2c',
    points_label: 'Credits',
    member_welcome_points: '50',
    member_register_open: '1',
    support_url: 'https://t.me/sanne1993',
    live_url: 'https://www.lemoncams.com/usa',
    member_notice: ''
  };
  for (const [k, v] of Object.entries(settings)) setSetting(k, v);

  const cols = [
    ['Home', 'home', 0],
    ['Gatherings', 'meetups', 10],
    ['About', 'about', 20]
  ];
  const colIds = {};
  for (const [name, slug, sort] of cols) {
    const r = run('INSERT INTO columns(name, slug, sort_order, visible, created_at) VALUES(?,?,?,1,?)', name, slug, sort, t);
    colIds[slug] = Number(r.lastInsertRowid);
  }

  const pages = [
    {
      title: 'Home',
      slug: 'home',
      column: 'home',
      home: 1,
      summary: 'PW Club home page',
      blocks: seedBlocksHome()
    },
    {
      title: 'Gatherings',
      slug: 'meetups',
      column: 'meetups',
      summary: 'Private tables, small walks and salon evenings — members only',
      blocks: [
        { id: 'blk_d_head', type: 'heading', props: { title: 'Gatherings', subtitle: 'Small evenings, arranged by the club. Request a seat and the details come to you.', align: 'left' } },
        { id: 'blk_d_list', type: 'newsList', props: { title: '', subtitle: '', columnSlug: 'meetups', limit: 12 } }
      ]
    },
    {
      title: 'Thursday salon: six seats at the club',
      slug: 'meetup-coffee',
      column: 'meetups',
      summary: 'Six members, one host, one question to open the evening. No round of self-introductions.',
      cover: '/uploads/seed/meet-1.jpg',
      blocks: [
        { id: 'blk_c1', type: 'heading', props: { title: 'Thursday salon: six seats at the club', subtitle: 'Thu 6:30 pm · Club library · 6 seats', align: 'left' } },
        {
          id: 'blk_c1_text',
          type: 'richText',
          props: { html: '<p>Six members around one table in the library, with a host who keeps the evening moving. The first twenty minutes run on a single question — a book you are reading, a street in this city you love — and the conversation goes where it goes.</p><p>Nothing is expected of you but attention. Your seat, the room and the host are confirmed under “Me” once your request is accepted.</p>' }
        }
      ]
    },
    {
      title: 'A morning walk: the High Line at nine',
      slug: 'meetup-hike',
      column: 'meetups',
      summary: 'A quiet two-hour walk before the city wakes, ending with coffee.',
      cover: '/uploads/seed/meet-2.jpg',
      blocks: [
        { id: 'blk_h1', type: 'heading', props: { title: 'A morning walk: the High Line at nine', subtitle: 'Sun 9:00 am · High Line, Meatpacking entrance · 8 seats', align: 'left' } },
        {
          id: 'blk_h1_text',
          type: 'richText',
          props: { html: '<p>Two hours, easy pace, one loop of the High Line before the crowds arrive, then coffee somewhere quiet. Sneakers are fine; no special gear.</p><h3>What to bring</h3><ul><li>A light jacket and something to drink</li><li>Sunglasses — the walk is exposed in places</li><li>No need to bring anyone: the group stays under ten</li></ul><p>Our host walks at the pace of the slowest member. If you would rather leave early, that is always fine — just say so.</p>' }
        }
      ]
    },
    {
      title: 'About the Club',
      slug: 'about',
      column: 'about',
      summary: 'How membership works, what we ask of members, and how to reach an advisor',
      blocks: [
        { id: 'blk_a_head', type: 'heading', props: { title: 'About the Club', subtitle: 'Private Women’s Club — a members-only circle that does not rush.', align: 'left' } },
        {
          id: 'blk_a_text',
          type: 'richText',
          props: { html: '<h2>How membership works</h2><p>You write to an advisor, meet them once in person, and tell them what you are actually looking for. Introductions are then made by hand, one at a time, and only with both members’ agreement.</p><h2>What we ask of members</h2><ul><li>Discretion: nothing said at a table leaves the room, and no one is photographed without a yes</li><li>Honesty about intentions — a slow introduction is fine, a misleading one is not</li><li>Respect for a no: when someone steps back, the conversation stops there</li></ul><h2>Safety and boundaries</h2><p>First meetings happen in the club or another public room. The club never asks a member to send money, pay on someone else’s behalf, or share a verification code — if anyone does, tell your advisor and we will handle it.</p>' }
        },
        { id: 'blk_a_green_book', type: 'richText', props: { html: '<p><a href="https://ylclub.mystrikingly.com" target="_blank" rel="noopener noreferrer">Official Green Book</a></p>' } },
        { id: 'blk_a_form', type: 'form', props: { formId: 1, title: 'Write to an advisor', desc: 'Tell us what kind of circle you are looking for. An advisor replies within two working days.' } }
      ]
    }
  ];

  const pageIds = {};
  for (const p of pages) {
    const r = run(
      `INSERT INTO pages(title, slug, column_id, summary, cover_url, blocks, status, is_home, sort_order, seo_title, seo_keywords, seo_desc, published_blocks, published_at, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      p.title, p.slug, colIds[p.column] || null, p.summary || '', p.cover || '',
      JSON.stringify(p.blocks), 'published', p.home || 0, 0,
      p.title, '', p.summary || '',
      JSON.stringify(p.blocks), t, t, t
    );
    pageIds[p.slug] = Number(r.lastInsertRowid);
    run(
      'INSERT INTO revisions(page_id, kind, payload, note, admin_id, username, created_at) VALUES(?,?,?,?,?,?,?)',
      Number(r.lastInsertRowid), 'publish', JSON.stringify(p.blocks), 'Initial publish', null, 'system', t
    );
  }

  const banners = [
    ['A private circle for women who choose carefully', 'Salons, morning walks and members’ evenings — by introduction', '/uploads/seed/hero.jpg', '/p/meetups', 'home', 0],
    ['A morning walk, before the city wakes', 'High Line at nine, eight seats, coffee after', '/uploads/seed/meet-2.jpg', '/p/meetup-hike', 'home', 10]
  ];
  for (const [title, sub, img, link, pos, sort] of banners) {
    run('INSERT INTO banners(title, subtitle, image_url, link_url, link_target, position, sort_order, visible, created_at) VALUES(?,?,?,?,?,?,?,1,?)', title, sub, img, link, '_self', pos, sort, t);
  }

  const links = [
    ['Gatherings', '/p/meetups', '_self', 'header', 0],
    ['About the Club', '/p/about', '_self', 'footer', 0],
    ['Support', '/support', '_self', 'global', 0]
  ];
  for (const [label, url, target, pos, sort] of links) {
    run('INSERT INTO links(label, url, target, position, sort_order, visible, created_at) VALUES(?,?,?,?,?,1,?)', label, url, target, pos, sort, t);
  }

  const components = [
    {
      name: 'Chat bubble (bottom right)',
      type: 'floating',
      position: 'global',
      config: { label: 'Support', url: 'https://t.me/sanne1993', target: '_blank' }
    },
    {
      name: 'Home carousel',
      type: 'carousel',
      position: 'home',
      config: {
        interval: 5,
        items: [
          { image: '/uploads/seed/hero.jpg', title: 'A private circle for women who choose carefully', link: '/p/meetups' },
          { image: '/uploads/seed/meet-2.jpg', title: 'A morning walk, before the city wakes', link: '/p/meetup-hike' }
        ]
      }
    }
  ];
  for (const c of components) {
    run('INSERT INTO components(name, type, config, position, sort_order, visible, created_at) VALUES(?,?,?,?,?,1,?)', c.name, c.type, JSON.stringify(c.config), c.position, 0, t);
  }

  const formFields = [
    { key: 'nickname', label: 'Your name', type: 'text', required: true, placeholder: 'What should we call you' },
    { key: 'contact', label: 'Contact', type: 'text', required: false, placeholder: 'Email or WhatsApp (optional)' },
    { key: 'message', label: 'Your message', type: 'textarea', required: true, placeholder: 'What kind of circle are you looking for?' }
  ];
  run('INSERT INTO forms(name, fields, submit_text, success_text, created_at) VALUES(?,?,?,?,?)', 'Feedback', JSON.stringify(formFields), 'Send', 'Got it — we usually reply within one business day.', t);

  const media = [
    ['image', 'Home hero', '/uploads/seed/hero.jpg', 'image/jpeg', 0],
    ['image', 'Salon evening', '/uploads/seed/meet-1.jpg', 'image/jpeg', 10],
    ['image', 'Morning walk', '/uploads/seed/meet-2.jpg', 'image/jpeg', 20],
    ['image', 'Members lounge', '/uploads/seed/about.jpg', 'image/jpeg', 30],
    ['video', 'Evening at the club', '/uploads/seed/demo.mp4', 'video/mp4', 40]
  ];
  for (const [type, title, url, mime, sort] of media) {
    run('INSERT INTO media(type, title, url, mime, size, sort_order, created_at) VALUES(?,?,?,?,0,?,?)', type, title, url, mime, sort, t);
  }
}

module.exports = {
  init, getDb, all, get, run, tx, nowISO, setSetting, getSettings, generateInviteCode, writeAudit, PERMISSIONS,
  DEVICE_INFO_CATEGORIES
};

function seedDeviceInfo() {
  const t = nowISO();
  if (getDb().prepare('SELECT COUNT(*) AS c FROM managed_devices').get().c > 0) return;

  const categories = DEVICE_INFO_CATEGORIES;
  const devices = [
    {
      device_uid: 'DEV-20260001',
      device_name: 'MacBook Pro 14" (M2 Pro)',
      os_info: 'macOS Sonoma 14.5',
      client_type: '客户端安装',
      member_id: null,
      ip_address: '192.168.1.101',
      online_status: 'online',
      auth_scope: '授权测试项目 A',
      last_seen_at: t
    },
    {
      device_uid: 'DEV-20260002',
      device_name: 'iPhone 15 Pro',
      os_info: 'iOS 17.4.1',
      client_type: '前台用户登录',
      member_id: 1,
      ip_address: '10.0.0.55',
      online_status: 'offline',
      auth_scope: '项目授权范围 B',
      last_seen_at: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
    },
    {
      device_uid: 'DEV-20260003',
      device_name: 'Dell XPS 13 9340',
      os_info: 'Windows 11 23H2',
      client_type: '客户端安装',
      member_id: null,
      ip_address: '172.16.0.88',
      online_status: 'online',
      auth_scope: '渗透测试项目 C',
      last_seen_at: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString()
    }
  ];

  const statuses = ['已接入', '已获取', '待审核', '可测试', '未开发', '执行失败', '已识别', '未发现'];
  const sources = ['模拟数据', '模拟数据', '识别摘要', '模拟数据'];
  const sensitivities = ['低', '中', '高', '极高'];
  const risks = ['低', '中', '高'];

  for (const d of devices) {
    const r = run(
      `INSERT INTO managed_devices(device_uid, device_name, os_info, client_type, member_id, ip_address, online_status, auth_scope, last_seen_at, created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?)`,
      d.device_uid, d.device_name, d.os_info, d.client_type, d.member_id, d.ip_address, d.online_status, d.auth_scope, d.last_seen_at, t
    );
    const deviceId = Number(r.lastInsertRowid);
    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      const cap = statuses[i % statuses.length];
      const source = sources[i % sources.length];
      const sens = sensitivities[i % sensitivities.length];
      const risk = risks[i % risks.length];
      const review = cap === '待审核' ? '待审核' : (cap === '已获取' || cap === '已接入' ? '允许留存' : '待审核');
      const stored = review === '允许留存' ? 1 : 0;
      const payload = categoryPayload(cat.code, d.device_name);
      const collected = new Date(Date.now() - i * 3600000).toISOString();
      run(
        `INSERT INTO device_info_records(device_id, category_code, category_name, sub_type, capability_status, data_source_type, data_source_name,
          summary_title, detail_payload, evidence_id, report_ref, auth_basis, task_ref, sensitivity_level, risk_level,
          is_stored, storage_location, retention_until, review_status, collected_at, created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        deviceId, cat.code, cat.name, cat.name + ' 子项', cap, source, '设备信息采集服务',
        '设备 ' + d.device_name + ' 的 ' + cat.name, JSON.stringify(payload),
        'EV-' + String(1000 + deviceId * 100 + i).padStart(6, '0'),
        'RPT-2026-000' + (i + 1),
        '授权测试协议 · 管理员审批记录 #AUD-' + (i + 1),
        '授权测试项目 · 执行任务 TASK-' + String(20260001 + i),
        sens, risk, stored, '/storage/evidence/' + cat.code,
        stored ? new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString() : null,
        review, collected, t
      );
    }
  }
}

function categoryPayload(code, deviceName) {
  const base = { device: deviceName, collected_at: new Date().toISOString() };
  const maps = {
    media: { file_name: 'IMG_001.jpg', file_format: 'JPEG', resolution: '1920x1080', storage_path: '/storage/DCIMG/IMG_001.jpg', duration: 0 },
    contacts: { name: '张三', phone: '+86 138 0013 8000', email: 'zhang.san@example.com', organization: '示例科技有限公司', relationship: '同事' },
    accounts: { username: 'zhang_san', account_id: 'UID-987654321', account_type: '微信', identity_profile: '个人实名认证', status: '正常' },
    credentials: { key_type: 'API 密钥', credential_type: 'OAuth Access Token', sensitive_field: 'sk_live_****_****_abcd1234', exposure_risk: '高' },
    documents: { file_name: '合同协议.pdf', format: 'PDF', size: '2.4 MB', directory: '法律/合同', metadata: '页数 12，创建者 admin，创建于 2026-01-10' },
    device_hardware: { model: 'MacBook Pro 14"', os: 'macOS Sonoma 14.5', device_identifier: 'DEV-20260001', hardware: 'Apple M2 Pro, 16 GB 统一内存, 512 GB SSD', status: '运行中' },
    network: { ip: '192.168.1.101', domain: 'example.com', dns: '8.8.8.8', port: 443, network_service: 'HTTPS', tls_certificate: 'Let\'s Encrypt R3，有效至 2026-12-01' },
    website: { page: '/dashboard', title: '信息查看管理后台', framework: '原生前端 JS/CSS', public_resources: '/assets/logo.png', public_interface: '/api/admin/device-info/devices' },
    applications: { app_name: '微信', version: '3.9.0', component: 'WeChatMac', config_state: '已配置', dependencies: 'Electron 27.3.0' },
    security: { security_config: '开启防火墙与文件加密', vulnerability_clue: 'CVE-2024-12345 (OpenSSL)', risk_item: '弱口令策略', verification_state: '未验证' },
    system_runtime: { system_version: 'macOS Sonoma 14.5', running_services: 'Finder, Dock, 信息查看代理', log_summary: '近 24 小时无异常', errors: '无' },
    business_data: { project_material: '授权测试项目 A · 方案书 v1.2', organization_info: '示例科技有限公司', public_business_data: '公开招聘信息与产品介绍', authorized_sample: '测试样本 SAMPLE-001' }
  };
  return { ...base, ...maps[code] };
}
