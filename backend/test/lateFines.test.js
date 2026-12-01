// The automatic late-contribution fine (§7.5): which member-weeks it charges.
//
// No database: the rule is a pure function over the ledger payload
// (utils/lateFines), and the ledger engine is itself pure over a settings config, so the two can
// be asked the same question the night asks — "who paid nothing in a week that has closed?" — and
// the answer can be read line by line.
//
// 2026-09-11 is the Friday week 92 (the carried-forward week) opens on, so:
//   week 93  Fri 18 Sep → Thu 24 Sep
//   week 94  Fri 25 Sep → Thu 1 Oct
//   week 95  Fri 2 Oct  → Thu 8 Oct   (the week running in these tests)
const test = require('node:test');
const assert = require('node:assert/strict');

const { parseEatDate, resolveConfig, weekRange } = require('../src/utils/weekCycle');
const { computeMemberLedger } = require('../src/utils/memberLedger');
const { lateFinesDue, lateFineKey, normaliseFromWeek } = require('../src/utils/lateFines');

const config = resolveConfig({
  cycleStartWeek: 92,
  weeklyAmount: 1400,
  chaiAmount: 100,
  weekAnchorDate: parseEatDate('2026-09-11'),
});

// Friday of week 95: weeks 93 and 94 have closed, 95 is running.
const NOW = parseEatDate('2026-10-02').getTime();

const payment = (amount, date) => ({
  _id: `contribution-${amount}-${String(date)}`,
  amount,
  grossAmount: null,
  date,
  bucket: 'weekly',
  isGroupFund: false,
});

const member = (id, extra = {}) => ({
  _id: id,
  name: id,
  active: true,
  joinDate: parseEatDate('2026-09-11'),
  openingBalance: 0,
  ...extra,
});

function dueFor(members, contributionsByMember = new Map(), { settings = {}, existingKeys = new Set() } = {}) {
  const ledgers = new Map(
    members.map((m) => [
      String(m._id),
      computeMemberLedger({
        member: m,
        contributions: contributionsByMember.get(String(m._id)) || [],
        config,
        now: NOW,
      }),
    ])
  );
  return lateFinesDue({ members, ledgers, config, settings, now: NOW, existingKeys });
}

test('a closed week nobody paid is charged, and the carried-forward week is not', () => {
  const m = member('m1');
  const result = dueFor([m]);

  assert.equal(result.currentWeek, 95);
  assert.equal(result.fromWeek, 93, 'the week after the opening week is the first that can be fined');
  assert.deepEqual(result.due.map((item) => item.week), [93, 94]);
  assert.equal(result.due[0].key, lateFineKey('m1', 93));
  assert.equal(result.due[0].paid, 0);
  assert.equal(result.due[0].expected, 1400);
  assert.equal(result.due[0].endDate.getTime(), weekRange(94, config).startDate.getTime() - 1);
});

test('the week still running is never due, and never in the weeks checked', () => {
  const result = dueFor([member('m1')]);
  assert.ok(!result.weeks.includes(95), 'week 95 has not closed');
  assert.ok(result.due.every((item) => item.week < 95));
});

test('a week that was paid is left alone, and one that was partly paid is arrears, not a fine', () => {
  const paid = member('paid');
  const partial = member('partial');
  const contributions = new Map([
    [String(paid._id), [payment(1400, parseEatDate('2026-09-18'))]],
    [String(partial._id), [payment(700, parseEatDate('2026-09-18'))]],
  ]);

  const result = dueFor([paid, partial], contributions);
  const weeksFor = (id) => result.due.filter((item) => String(item.member._id) === id).map((item) => item.week);

  assert.deepEqual(weeksFor('paid'), [94], 'week 93 was answered');
  assert.deepEqual(weeksFor('partial'), [94], 'part of week 93 was paid, so it is not a NILL week');
});

test('a member above the group’s money line is not fined', () => {
  const ahead = member('ahead', { openingBalance: 200000 });
  const result = dueFor([ahead]);
  assert.deepEqual(result.due, []);
});

test('a member who joined after a week closed is not fined for that week', () => {
  const lateJoiner = member('late', { joinDate: parseEatDate('2026-09-28') });
  const result = dueFor([lateJoiner]);
  assert.deepEqual(result.due.map((item) => item.week), [94]);
});

test('a member who left is not fined for weeks after his accounting stopped', () => {
  // He left on 20 September, inside week 93. The ledger stops his weeks there, so neither 93 (not
  // yet closed when he went) nor 94 can be charged — and the job only ever hands over active
  // members anyway; this is the rule holding even if one is passed to it.
  const gone = member('gone', { active: false, deactivatedAt: parseEatDate('2026-09-20') });
  const result = dueFor([gone]);
  assert.deepEqual(result.due, []);
});

test('a fine already on the books is not proposed again — a voided one included', () => {
  const m = member('m1');
  const existingKeys = new Set([lateFineKey('m1', 93)]);
  const result = dueFor([m], new Map(), { existingKeys });

  assert.deepEqual(result.due.map((item) => item.week), [94]);
  assert.equal(result.alreadyIssued, 1);
});

test('the first week can be drawn later, and a future one leaves nothing due', () => {
  const m = member('m1');
  assert.deepEqual(dueFor([m], new Map(), { settings: { lateFineFromWeek: 94 } }).due.map((i) => i.week), [94]);
  assert.deepEqual(dueFor([m], new Map(), { settings: { lateFineFromWeek: 120 } }).due, []);
});

test('the start week falls back to the first scored week, never the opening week', () => {
  assert.equal(normaliseFromWeek(null, config), 93);
  assert.equal(normaliseFromWeek('', config), 93);
  assert.equal(normaliseFromWeek(92, config), 93, 'the carried-forward week has no contribution of its own');
  assert.equal(normaliseFromWeek(7, config), 93);
  assert.equal(normaliseFromWeek(96, config), 96);
});

test('two members never share a fine key', () => {
  assert.notEqual(lateFineKey('a', 93), lateFineKey('b', 93));
  assert.notEqual(lateFineKey('a', 93), lateFineKey('a', 94));
});
