'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const db = require('../lib/db');
const member = require('../lib/member');
const site = require('../lib/site');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yhwz-activation-round-'));

test('multi-select debit returns principal and the persisted random bonus when its five-minute cycle closes', () => {
  db.init(dataDir);
  const demo = db.get('SELECT * FROM members WHERE username=?', 'demo001');
  const initialBalance = Number(demo.points);
  assert.deepEqual(member.getActivationRewardTiers(), [
    { maxPoints: 100, minPercent: 20, maxPercent: 30 },
    { maxPoints: 500, minPercent: 30, maxPercent: 50 },
    { maxPoints: null, minPercent: 0, maxPercent: 0 }
  ]);
  const now = Date.now;
  const fixedNow = Math.floor(now() / member.ACTIVATION_CYCLE_MS) * member.ACTIVATION_CYCLE_MS + 1000;
  Date.now = () => fixedNow;
  let request;
  let secondRequest;
  try {
    request = member.createActivationRequest(demo.id, {
      category: '安全验证',
      ratings: ['一般', '很棒', '完美', '其他'],
      unitPoints: 10,
      detail: 'round test'
    }, '127.0.0.1');
    secondRequest = member.createActivationRequest(demo.id, {
      category: '会员激活',
      ratings: ['一般'],
      unitPoints: 5
    }, '127.0.0.1');
  } finally {
    Date.now = now;
  }

  assert.equal(request.unit_points, 10);
  assert.equal(request.points, 40);
  assert(request.bonus_percent >= 20 && request.bonus_percent <= 30);
  assert.equal(request.bonus_points, Math.floor(request.points * request.bonus_percent / 100));
  assert.equal(request.reward_points, request.points + request.bonus_points);
  assert.equal(request.status, 'pending');
  assert.equal(secondRequest.cycle_id, request.cycle_id);
  assert.equal(secondRequest.points, 5);
  assert(secondRequest.bonus_percent >= 20 && secondRequest.bonus_percent <= 30);
  assert.equal(secondRequest.bonus_points, 1);
  assert.equal(secondRequest.reward_points, 6);
  const accountHtml = site.renderAccount(db.get('SELECT * FROM members WHERE id=?', demo.id), db.getSettings());
  for (const asset of ['activation-transport-brands.svg', 'activation-hotel-brands.svg', 'activation-security.svg', 'activation-member-card.png']) {
    assert(accountHtml.includes(asset), `member activation page should use ${asset}`);
  }
  assert(accountHtml.includes('SIXT, Hertz, Enterprise, Avis'));
  assert(accountHtml.includes('Marriott International, Hilton, Hyatt, IHG'));
  assert(accountHtml.includes('data-activation-label="Vehicle advertiser"'));
  assert(accountHtml.includes('>Submit</button>'));
  assert(accountHtml.includes('Total debit: 0 credits'));
  assert(!/[一-龯]/.test(accountHtml));
  const memberCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'member.css'), 'utf8');
  assert(memberCss.includes('grid-template-columns: repeat(4, minmax(0, 1fr))'));
  assert(memberCss.includes('.activation-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }'));
  assert.equal(db.get('SELECT points FROM members WHERE id=?', demo.id).points, initialBalance - 45);
  const pendingReturn = request.reward_points + secondRequest.reward_points;
  db.run('UPDATE members SET points=? WHERE id=?', 99999999 - pendingReturn, demo.id);
  assert.throws(
    () => member.addPoints(demo.id, 1, 'admin', 'balance cap test', 'admin'),
    (error) => error.status === 400
  );
  db.run('UPDATE members SET points=? WHERE id=?', initialBalance - 45, demo.id);
  assert.throws(
    () => member.reviewActivationRequest(demo.id, request.id, 'approved', '', 'admin', '127.0.0.1'),
    (error) => error.status === 409
  );

  const cycleEnd = request.cycle_id * member.ACTIVATION_CYCLE_MS;
  assert.equal(member.settleDueActivationRounds(cycleEnd - 1).settled.length, 0);
  const settlement = member.settleDueActivationRounds(cycleEnd);
  assert.equal(settlement.failures.length, 0);
  assert.equal(settlement.settled.length, 2);
  assert.equal(settlement.settled.reduce((total, row) => total + row.rewardPoints, 0), pendingReturn);
  const expectedBalance = initialBalance + request.bonus_points + secondRequest.bonus_points;
  assert.equal(db.get('SELECT points FROM members WHERE id=?', demo.id).points, expectedBalance);

  const repeatedSettlement = member.settleDueActivationRounds(cycleEnd);
  assert.equal(repeatedSettlement.settled.length, 0);
  assert.equal(db.get('SELECT points FROM members WHERE id=?', demo.id).points, expectedBalance);
  const requestsBeforeInvalid = db.get('SELECT COUNT(*) AS count FROM activation_requests WHERE member_id=?', demo.id).count;
  assert.throws(
    () => member.createActivationRequest(demo.id, {
      category: '安全验证',
      ratings: ['一般', '很棒', '完美', '其他'],
      unitPoints: 250001,
      detail: 'too many points'
    }, '127.0.0.1'),
    (error) => error.status === 400
  );
  assert.throws(
    () => member.createActivationRequest(demo.id, {
      category: '安全验证',
      ratings: ['一般'],
      unitPoints: expectedBalance + 1
    }, '127.0.0.1'),
    (error) => error.status === 400
  );
  assert.equal(db.get('SELECT COUNT(*) AS count FROM activation_requests WHERE member_id=?', demo.id).count, requestsBeforeInvalid);
  const history = member.listActivationRequests(demo.id).find((row) => row.id === request.id);
  assert.equal(history.status, 'approved');
  assert.equal(history.reward_points, request.reward_points);
  const ledger = db.all('SELECT delta,type FROM point_logs WHERE member_id=? ORDER BY id', demo.id);
  assert(ledger.some((row) => row.type === 'activation_gift_debit' && row.delta === -40));
  assert(ledger.some((row) => row.type === 'activation_gift_return' && row.delta === request.reward_points));
  assert(ledger.some((row) => row.type === 'activation_gift_debit' && row.delta === -5));
  assert(ledger.some((row) => row.type === 'activation_gift_return' && row.delta === secondRequest.reward_points));
});

test.after(() => {
  db.getDb().close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});
