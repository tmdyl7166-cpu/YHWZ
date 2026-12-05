'use strict';
/**
 * 会员域：注册登录、会话、积分账本。
 *
 * 设计约束（重要）：
 * - 积分是站内权益凭证，只能由「管理员调整 / 注册赠送 / 周期结算的激活申请」产生，
 *   不提供任何充值、提现、转账、兑换现金的入口。
 * - 每次余额变动都写 point_logs（含变动值、变动后余额、来源、操作人），
 *   余额以账本为准，member.points 只是当前值的冗余字段。
 * - 余额不允许为负：管理员扣减也不能扣成负数。
 */
const crypto = require('node:crypto');
const { all, get, run, tx, nowISO, getSettings } = require('./db');
const { hashPassword, verifyPassword, tokenHash } = require('./auth');

const MEMBER_COOKIE = 'ylmid';
const SESSION_TTL = 7 * 24 * 3600 * 1000;
const MAX_POINTS = 99999999;
const ACTIVATION_CYCLE_MS = 5 * 60 * 1000;
const DEFAULT_ACTIVATION_REWARD_TIERS = [
  { maxPoints: 100, minPercent: 20, maxPercent: 30 },
  { maxPoints: 500, minPercent: 30, maxPercent: 50 },
  { maxPoints: null, minPercent: 0, maxPercent: 0 }
];
const ACTIVATION_CATEGORIES = ['车费广告商', '酒店广告商', '安全验证', '会员激活'];
const ACTIVATION_RATINGS = ['一般', '很棒', '完美', '其他'];
const ACTIVATION_CATEGORY_CODES = {
  'vehicle-advertiser': '车费广告商',
  'hotel-advertiser': '酒店广告商',
  'security-verification': '安全验证',
  'membership-activation': '会员激活'
};
const ACTIVATION_RATING_CODES = {
  average: '一般',
  great: '很棒',
  perfect: '完美',
  other: '其他'
};
const ACTIVATION_CATEGORY_LABELS = {
  '车费广告商': 'Vehicle advertiser',
  '酒店广告商': 'Hotel advertiser',
  '安全验证': 'Security verification',
  '会员激活': 'Membership activation'
};
const ACTIVATION_RATING_LABELS = { '一般': 'Average', '很棒': 'Great', '完美': 'Perfect', '其他': 'Other' };
const registrationChallenges = new Map();

class MemberError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function normalizeActivationRewardTiers(value) {
  let tiers = value;
  if (typeof tiers === 'string') {
    try { tiers = JSON.parse(tiers); } catch (_) { throw new MemberError(400, 'Reward tiers must be valid JSON'); }
  }
  if (!Array.isArray(tiers) || !tiers.length || tiers.length > 10) {
    throw new MemberError(400, 'Configure between 1 and 10 reward tiers');
  }
  let previousMax = 0;
  const normalized = tiers.map((tier, index) => {
    const maxPoints = tier && tier.maxPoints;
    const minPercent = Number(tier && tier.minPercent);
    const maxPercent = Number(tier && tier.maxPercent);
    const isLast = index === tiers.length - 1;
    if ((!isLast && (!Number.isInteger(maxPoints) || maxPoints <= previousMax || maxPoints > 1000000)) ||
        (isLast && maxPoints !== null && (!Number.isInteger(maxPoints) || maxPoints <= previousMax || maxPoints > 1000000))) {
      throw new MemberError(400, 'Reward tier limits must increase; only the final tier may be unlimited');
    }
    if (!Number.isInteger(minPercent) || !Number.isInteger(maxPercent) ||
        minPercent < 0 || maxPercent > 100 || minPercent > maxPercent) {
      throw new MemberError(400, 'Reward percentages must be whole numbers from 0 to 100, with minimum no greater than maximum');
    }
    if (maxPoints !== null) previousMax = maxPoints;
    return { maxPoints, minPercent, maxPercent };
  });
  if (normalized[normalized.length - 1].maxPoints !== null) {
    throw new MemberError(400, 'The final reward tier must have no upper limit');
  }
  return normalized;
}

function getActivationRewardTiers() {
  const settings = getSettings();
  return normalizeActivationRewardTiers(settings.activation_reward_tiers || DEFAULT_ACTIVATION_REWARD_TIERS);
}

function parseActivationRatings(value) {
  let parsed;
  try { parsed = JSON.parse(String(value || '')); } catch (_) { parsed = null; }
  const values = Array.isArray(parsed) ? parsed : [value];
  return [...new Set(values.map((rating) => ACTIVATION_RATING_CODES[String(rating)] || String(rating))
    .filter((rating) => ACTIVATION_RATINGS.includes(rating)))];
}

function normalizeUsername(input) {
  const u = String(input || '').trim();
  if (!/^[a-zA-Z0-9_]{4,20}$/.test(u)) throw new MemberError(400, 'Username must be 4-20 letters, numbers or underscores');
  return u;
}

function validatePassword(pwd) {
  const p = String(pwd || '');
  if (p.length < 8) throw new MemberError(400, 'Password must be at least 8 characters');
  if (p.length > 64) throw new MemberError(400, 'Password is too long (max 64 characters)');
  return p;
}

function publicMember(m) {
  if (!m) return null;
  return {
    id: m.id,
    username: m.username,
    nickname: m.nickname,
    avatar_url: m.avatar_url,
    level: m.level,
    points: m.points,
    status: m.status,
    created_at: m.created_at,
    last_login_at: m.last_login_at
  };
}

function memberCode(id) {
  return 'U' + String(id).padStart(6, '0');
}

function createSession(memberId, req, ip) {
  const token = crypto.randomBytes(32).toString('hex');
  const sessionId = crypto.randomUUID();
  const expires = Date.now() + SESSION_TTL;
  run('INSERT INTO member_sessions(token_hash, session_id, member_id, expires_at, created_at, ip, ua) VALUES(?,?,?,?,?,?,?)',
    tokenHash(token), sessionId, memberId, expires, nowISO(), ip || '', String(req.headers['user-agent'] || '').slice(0, 300));
  return token;
}

function cookieHeader(token, req, maxAge) {
  const secure = /^https:/i.test(String(req.headers['x-forwarded-proto'] || '')) ? '; Secure' : '';
  return `${MEMBER_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function parseCookie(req, name) {
  const raw = req.headers.cookie || '';
  const m = new RegExp('(?:^|;\\s*)' + name + '=([^;]+)').exec(raw);
  return m ? decodeURIComponent(m[1]) : '';
}

function getMemberFromReq(req) {
  const token = parseCookie(req, MEMBER_COOKIE);
  if (!token) return null;
  const th = tokenHash(token);
  const row = get('SELECT * FROM member_sessions WHERE token_hash=?', th);
  if (!row) return null;
  if (Number(row.expires_at) < Date.now()) {
    run('DELETE FROM member_sessions WHERE token_hash=?', th);
    return null;
  }
  const member = get('SELECT * FROM members WHERE id=?', row.member_id);
  if (!member || !member.status) return null;
  return member;
}

function logAction(memberId, action, detail, ip) {
  run('INSERT INTO member_logs(member_id, action, detail, ip, created_at) VALUES(?,?,?,?,?)',
    memberId, action, String(detail || '').slice(0, 300), ip || '', nowISO());
}

function applyPointsChange(memberId, delta, type, note, operator, maxChange = 1000000, excludePendingRequestId = null) {
  const change = Math.trunc(Number(delta));
  if (!Number.isFinite(change) || change === 0) throw new MemberError(400, 'Credit change must be a non-zero whole number');
  if (Math.abs(change) > maxChange) throw new MemberError(400, `A single change cannot exceed ${maxChange.toLocaleString()}`);
  const member = get('SELECT * FROM members WHERE id=?', memberId);
  if (!member) throw new MemberError(404, 'Member not found');
  const balance = Number(member.points) + change;
  if (balance < 0) throw new MemberError(400, `Not enough credits. Current balance: ${member.points}`);
  if (balance > MAX_POINTS) throw new MemberError(400, 'Credit balance exceeds the limit');
  if (change > 0) {
    const pending = excludePendingRequestId === null
      ? get("SELECT COALESCE(SUM(points + bonus_points),0) AS total FROM activation_requests WHERE member_id=? AND status='pending' AND cycle_id IS NOT NULL", memberId)
      : get("SELECT COALESCE(SUM(points + bonus_points),0) AS total FROM activation_requests WHERE member_id=? AND status='pending' AND cycle_id IS NOT NULL AND id<>?", memberId, excludePendingRequestId);
    if (balance + Number(pending.total) > MAX_POINTS) {
      throw new MemberError(400, 'Credit change would exceed the balance limit after pending activation returns');
    }
  }
  run('UPDATE members SET points=? WHERE id=?', balance, memberId);
  run('INSERT INTO point_logs(member_id, delta, balance_after, type, note, operator, created_at) VALUES(?,?,?,?,?,?,?)',
    memberId, change, balance, type || 'adjust', String(note || '').slice(0, 200), operator || 'system', nowISO());
  return { balance, delta: change };
}

/** 积分变动唯一入口：写账本 + 更新余额，负数超支直接拒绝 */
function addPoints(memberId, delta, type, note, operator) {
  return tx(() => applyPointsChange(memberId, delta, type, note, operator));
}

function createRegistrationCaptcha() {
  const now = Date.now();
  for (const [token, challenge] of registrationChallenges) {
    if (challenge.expiresAt <= now) registrationChallenges.delete(token);
  }
  while (registrationChallenges.size >= 10000) {
    registrationChallenges.delete(registrationChallenges.keys().next().value);
  }
  const first = crypto.randomInt(10, 100);
  const second = crypto.randomInt(10, 100);
  const token = crypto.randomBytes(24).toString('hex');
  registrationChallenges.set(token, { answer: String(first + second), expiresAt: now + 5 * 60 * 1000 });
  return { token, prompt: `What is ${first} + ${second}?` };
}

function verifyRegistrationCaptcha(token, answer) {
  const key = String(token || '');
  const challenge = registrationChallenges.get(key);
  registrationChallenges.delete(key);
  const submitted = String(answer || '').trim();
  const submittedBuffer = Buffer.from(submitted);
  const answerBuffer = Buffer.from(challenge ? challenge.answer : '');
  if (!challenge || challenge.expiresAt <= Date.now() ||
      submittedBuffer.length !== answerBuffer.length ||
      !crypto.timingSafeEqual(submittedBuffer, answerBuffer)) {
    throw new MemberError(400, 'The verification answer is incorrect or expired. Please try again.');
  }
}

function registerMember({ username, password, nickname, inviteCode, captchaToken, captchaAnswer, ip, req }) {
  const settings = getSettings();
  if (String(settings.member_register_open ?? '1') !== '1') throw new MemberError(403, 'Sign-ups are closed right now');
  const u = normalizeUsername(username);
  validatePassword(password);
  if (get('SELECT id FROM members WHERE username=?', u)) throw new MemberError(409, 'That username is already taken');
  verifyRegistrationCaptcha(captchaToken, captchaAnswer);
  const code = String(inviteCode || '').trim().toUpperCase();
  if (!/^YH-[A-F0-9]{8}(?:-[A-F0-9]{8}){2}$/.test(code)) {
    throw new MemberError(400, 'Enter a valid invitation code');
  }
  const nick = String(nickname || '').trim().slice(0, 24) || u;
  const welcome = Math.max(0, Number(settings.member_welcome_points || 0));
  const t = nowISO();
  return tx(() => {
    const invite = get('SELECT * FROM invite_codes WHERE code=? COLLATE NOCASE AND used_at IS NULL AND revoked_at IS NULL', code);
    if (!invite) throw new MemberError(400, 'This invitation code is invalid, expired, or already used');
    const pwd = hashPassword(String(password));
    const r = run(
      `INSERT INTO members(username, password_hash, salt, nickname, avatar_url, level, points, status, note, created_at, register_ip)
       VALUES(?,?,?,?,?,1,0,1,'',?,?)`,
      u, pwd.hash, pwd.salt, nick, '', t, ip || ''
    );
    const id = Number(r.lastInsertRowid);
    const redeemed = run(
      'UPDATE invite_codes SET used_by=?, used_at=? WHERE id=? AND used_at IS NULL AND revoked_at IS NULL',
      id, t, invite.id
    );
    if (Number(redeemed.changes) !== 1) throw new MemberError(409, 'This invitation code has already been used');
    logAction(id, 'Sign up', 'username ' + u, ip);
    if (welcome > 0) applyPointsChange(id, welcome, 'welcome', 'Welcome credits', 'system');
    const token = createSession(id, req, ip);
    return { member: get('SELECT * FROM members WHERE id=?', id), token };
  });
}

const loginAttempts = new Map();

function loginMember({ username, password, ip, ua, req }) {
  const key = `${ip}|${username}`;
  const rec = loginAttempts.get(key) || { count: 0, at: 0 };
  if (rec.count >= 10 && Date.now() - rec.at < 10 * 60 * 1000) {
    throw new MemberError(429, 'Too many attempts. Try again in 10 minutes.');
  }
  const u = String(username || '').trim();
  const member = get('SELECT * FROM members WHERE username=?', u);
  if (!member || !verifyPassword(String(password || ''), member.password_hash, member.salt)) {
    loginAttempts.set(key, { count: rec.count + 1, at: Date.now() });
    throw new MemberError(401, 'Wrong account or password');
  }
  if (!member.status) throw new MemberError(403, 'This account is disabled. Please contact support.');
  loginAttempts.delete(key);
  run('UPDATE members SET last_login_at=?, last_login_ip=? WHERE id=?', nowISO(), ip || '', member.id);
  logAction(member.id, 'Log in', 'Signed in from the website', ip);
  const token = createSession(member.id, req, ip);
  return { member: get('SELECT * FROM members WHERE id=?', member.id), token };
}

function logoutMember(req) {
  const token = parseCookie(req, MEMBER_COOKIE);
  if (token) run('DELETE FROM member_sessions WHERE token_hash=?', tokenHash(token));
}

function changePassword(member, oldPwd, newPwd, ip, currentToken) {
  if (!verifyPassword(String(oldPwd || ''), member.password_hash, member.salt)) {
    throw new MemberError(400, 'Current password is incorrect');
  }
  validatePassword(newPwd);
  const pwd = hashPassword(String(newPwd));
  run('UPDATE members SET password_hash=?, salt=? WHERE id=?', pwd.hash, pwd.salt, member.id);
  // 改密后其它设备上的会话失效，当前这台保留
  if (currentToken) {
    run('DELETE FROM member_sessions WHERE member_id=? AND token_hash<>?', member.id, tokenHash(currentToken));
  }
  logAction(member.id, 'Password changed', 'Changed from the website', ip);
}

function listPoints(memberId, limit = 50) {
  return all('SELECT id, delta, balance_after, type, note, operator, created_at FROM point_logs WHERE member_id=? ORDER BY id DESC LIMIT ?', memberId, Number(limit) || 50);
}

function listActions(memberId, limit = 50) {
  return all('SELECT id, action, detail, ip, created_at FROM member_logs WHERE member_id=? ORDER BY id DESC LIMIT ?', memberId, Number(limit) || 50);
}

function listActivationRequests(memberId, limit = 50) {
  const boundedLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  return all(
    'SELECT id, member_id, category, rating, detail, points, status, review_note, reviewed_by, created_at, reviewed_at, cycle_id, unit_points, bonus_percent, bonus_points FROM activation_requests WHERE member_id=? ORDER BY id DESC LIMIT ?',
    memberId, boundedLimit
  ).map((request) => ({
    ...request,
    ratings: parseActivationRatings(request.rating),
    reward_points: request.cycle_id === null
      ? (request.status === 'approved' ? request.points : 0)
      : Number(request.points) + Number(request.bonus_points || 0)
  }));
}

function createActivationRequest(memberId, input, ip) {
  input = input || {};
  const categoryInput = String(input.category || '');
  const category = ACTIVATION_CATEGORY_CODES[categoryInput] || categoryInput;
  const selectedRatings = input.ratings === undefined
    ? (input.rating === undefined ? [] : [input.rating])
    : input.ratings;
  const unitPoints = Number(input.unitPoints === undefined ? input.points : input.unitPoints);
  const detail = String(input.detail || '').trim();
  if (!ACTIVATION_CATEGORIES.includes(category)) throw new MemberError(400, 'Select a valid activation category');
  if (!Array.isArray(selectedRatings) || selectedRatings.length > ACTIVATION_RATINGS.length) {
    throw new MemberError(400, 'Select valid ratings');
  }
  const ratings = [...new Set(selectedRatings.map((rating) =>
    ACTIVATION_RATING_CODES[String(rating)] || String(rating)))];
  if (!ratings.length || ratings.some((rating) => !ACTIVATION_RATINGS.includes(rating))) {
    throw new MemberError(400, 'Select valid ratings');
  }
  if (!Number.isInteger(unitPoints) || unitPoints < 1 || unitPoints > 1000000) {
    throw new MemberError(400, 'Single-item credits must be a whole number from 1 to 1,000,000');
  }
  if (ratings.includes('其他') && !detail) throw new MemberError(400, 'Add a note when selecting Other');
  if (detail.length > 200) throw new MemberError(400, 'The note cannot exceed 200 characters');
  const points = unitPoints * ratings.length;
  if (points > 1000000) throw new MemberError(400, 'The total debit cannot exceed 1,000,000 credits');
  const tiers = getActivationRewardTiers();
  const tier = tiers.find((item) => item.maxPoints === null || points <= item.maxPoints);
  const bonusPercent = crypto.randomInt(tier.minPercent, tier.maxPercent + 1);
  const bonusPoints = Math.floor(points * bonusPercent / 100);

  return tx(() => {
    const member = get('SELECT id,status,points FROM members WHERE id=?', memberId);
    if (!member || !member.status) throw new MemberError(403, 'This member account is unavailable');
    if (Number(member.points) < points) throw new MemberError(400, `Not enough credits. This submission requires ${points}; current balance: ${member.points}`);
    const pending = get(
      "SELECT COALESCE(SUM(points + bonus_points),0) AS total FROM activation_requests WHERE member_id=? AND status='pending' AND cycle_id IS NOT NULL",
      memberId
    );
    if (Number(member.points) + Number(pending.total) + bonusPoints > MAX_POINTS) {
      throw new MemberError(400, 'This request would exceed the balance limit after automatic settlement');
    }
    const now = Date.now();
    const cycleId = Math.floor(now / ACTIVATION_CYCLE_MS) + 1;
    const t = new Date(now).toISOString();
    const categoryLabel = ACTIVATION_CATEGORY_LABELS[category] || category;
    const ratingLabels = ratings.map((rating) => ACTIVATION_RATING_LABELS[rating] || rating);
    const debitNote = `Activation credits · TimeID ${cycleId} · ${categoryLabel} · ${ratingLabels.join(', ')}`;
    const debit = applyPointsChange(memberId, -points, 'activation_gift_debit', debitNote, 'member');
    const result = run(
      'INSERT INTO activation_requests(member_id,category,rating,detail,points,status,created_at,cycle_id,unit_points,bonus_percent,bonus_points) VALUES(?,?,?,?,?,\'pending\',?,?,?,?,?)',
      memberId, category, JSON.stringify(ratings), detail, points, t, cycleId, unitPoints, bonusPercent, bonusPoints
    );
    const id = Number(result.lastInsertRowid);
    const rewardPoints = points + bonusPoints;
    logAction(memberId, 'Activation submitted', `${categoryLabel} · ${ratingLabels.join(', ')} · ${unitPoints} × ${ratings.length} = ${points} · TimeID ${cycleId}${detail ? ` · ${detail}` : ''}`, ip);
    const request = get('SELECT id,member_id,category,rating,detail,points,status,review_note,reviewed_by,created_at,reviewed_at,cycle_id,unit_points,bonus_percent,bonus_points FROM activation_requests WHERE id=?', id);
    return { ...request, ratings, reward_points: rewardPoints, balance_after_debit: debit.balance };
  });
}

function settleDueActivationRounds(now = Date.now()) {
  const currentCycleId = Math.floor(Number(now) / ACTIVATION_CYCLE_MS) + 1;
  const dueRequests = all(
    "SELECT id,member_id,points,bonus_percent,bonus_points,cycle_id,category,rating FROM activation_requests WHERE status='pending' AND cycle_id IS NOT NULL AND cycle_id<? ORDER BY id",
    currentCycleId
  );
  const settled = [];
  const failures = [];

  for (const due of dueRequests) {
    try {
      const result = tx(() => {
        const request = get(
          "SELECT id,member_id,points,bonus_percent,bonus_points,cycle_id,category,rating FROM activation_requests WHERE id=? AND status='pending' AND cycle_id IS NOT NULL AND cycle_id<?",
          due.id, currentCycleId
        );
        if (!request) return null;
        const rewardPoints = Number(request.points) + Number(request.bonus_points || 0);
        const ratings = parseActivationRatings(request.rating);
        const categoryLabel = ACTIVATION_CATEGORY_LABELS[request.category] || request.category;
        const ratingLabels = ratings.map((rating) => ACTIVATION_RATING_LABELS[rating] || rating);
        const note = `TimeID ${request.cycle_id} settlement · ${categoryLabel} · ${ratingLabels.join(', ')} · principal ${request.points} + ${request.bonus_points} bonus (${request.bonus_percent}%) = ${rewardPoints}`;
        const credit = applyPointsChange(request.member_id, rewardPoints, 'activation_gift_return', note, 'system', 2000000, request.id);
        const reviewedAt = nowISO();
        const reviewNote = `TimeID ${request.cycle_id} closed; ${request.points} principal + ${request.bonus_points} bonus (${request.bonus_percent}%) = ${rewardPoints} credits returned automatically`;
        const updated = run(
          "UPDATE activation_requests SET status='approved',review_note=?,reviewed_by='system',reviewed_at=? WHERE id=? AND status='pending'",
          reviewNote, reviewedAt, request.id
        );
        if (Number(updated.changes) !== 1) throw new MemberError(409, '该激活赠送申请已结算');
        logAction(request.member_id, 'Activation credits returned', `Request #${request.id} · TimeID ${request.cycle_id} · ${rewardPoints} credits · balance ${credit.balance}`, 'system');
        return { id: request.id, memberId: request.member_id, cycleId: request.cycle_id, rewardPoints, balance: credit.balance };
      });
      if (result) settled.push(result);
    } catch (error) {
      failures.push({ id: due.id, error });
    }
  }
  return { settled, failures };
}

function reviewActivationRequest(memberId, requestId, decision, reviewNote, operator, ip) {
  if (!['approved', 'rejected'].includes(decision)) throw new MemberError(400, '无效的审核状态');
  const note = String(reviewNote || '').trim();
  if (note.length > 200) throw new MemberError(400, '审核说明不能超过 200 个字符');

  return tx(() => {
    const request = get('SELECT * FROM activation_requests WHERE id=? AND member_id=?', requestId, memberId);
    if (!request) throw new MemberError(404, '激活赠送申请不存在');
    if (request.status !== 'pending') throw new MemberError(409, '该申请已审核');
    if (request.cycle_id !== null) throw new MemberError(409, '该申请会在五分钟周期结束后自动返还，无需管理员审核');

    let balance = null;
    if (decision === 'approved') {
      const memo = `激活赠送申请 #${request.id}：${request.category} / ${parseActivationRatings(request.rating).join('、')}`;
      balance = applyPointsChange(memberId, request.points, 'activation_gift', memo, operator).balance;
    }

    const reviewedAt = nowISO();
    const updated = run(
      'UPDATE activation_requests SET status=?,review_note=?,reviewed_by=?,reviewed_at=? WHERE id=? AND status=\'pending\'',
      decision, note, operator || '', reviewedAt, request.id
    );
    if (Number(updated.changes) !== 1) throw new MemberError(409, '该申请已审核');

    const action = decision === 'approved' ? '激活赠送申请已通过' : '激活赠送申请已驳回';
    const detail = `#${request.id} · ${request.category} · ${parseActivationRatings(request.rating).join('、')} · ${request.points}${note ? ` · ${note}` : ''}`;
    logAction(memberId, action, detail, ip);

    return { id: request.id, status: decision, balance, reviewedAt };
  });
}

module.exports = {
  MEMBER_COOKIE,
  SESSION_TTL,
  ACTIVATION_CYCLE_MS,
  DEFAULT_ACTIVATION_REWARD_TIERS,
  ACTIVATION_CATEGORIES,
  ACTIVATION_RATINGS,
  ACTIVATION_CATEGORY_CODES,
  ACTIVATION_RATING_CODES,
  parseActivationRatings,
  normalizeActivationRewardTiers,
  getActivationRewardTiers,
  MemberError,
  normalizeUsername,
  validatePassword,
  publicMember,
  memberCode,
  cookieHeader,
  getMemberFromReq,
  logAction,
  addPoints,
  registerMember,
  createRegistrationCaptcha,
  verifyRegistrationCaptcha,
  loginMember,
  logoutMember,
  changePassword,
  listPoints,
  listActions,
  listActivationRequests,
  createActivationRequest,
  settleDueActivationRounds,
  reviewActivationRequest
};