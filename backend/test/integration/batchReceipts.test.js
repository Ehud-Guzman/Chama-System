// The receipts a batch of payments leaves behind, end to end.
//
// Most money reaches this office one member at a time, at the counter, and every one of those payments
// files a receipt and a statement (paymentDocuments.test.js). But a week collected in cash for the
// whole group, and a grid of cells typed in one go, are a dozen payments inside one press — and each
// of those rows is still a payment somebody handed over, so each one needs the numbered paper that
// proves it. What this suite pins down is that the batch files a receipt per row, that it does NOT
// draw or mail a statement for each row, and that taking a batch back out takes its receipts with it.
//
//   npm run test:integration
//   docker run -d --name chama-rehearsal -p 27017:27017 mongo:7
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-to-pass';
process.env.FINE_EMAILS = 'off';
process.env.STATEMENT_EMAILS = 'off';

const URI = process.env.TEST_MONGO_URI || '';
const skip = URI
  ? false
  : 'needs a scratch MongoDB — run npm run test:integration (see the note at the top of this file)';

const TEST_DB = 'chama-rehearsal-batch-receipts';
const targetFor = (name) => URI.replace(/\/[^/?]*(\?|$)/, `/${name}$1`);

if (URI && !/rehearsal|scratch|test/i.test(URI)) {
  throw new Error(
    `TEST_MONGO_URI (${URI}) does not look like a scratch database — refusing to run. ` +
      'Name it with "rehearsal", "scratch" or "test" in it.'
  );
}

const app = require('../../src/app');
const Member = require('../../src/models/Member');
const User = require('../../src/models/User');
const Contribution = require('../../src/models/Contribution');
const IssuedReceipt = require('../../src/models/IssuedReceipt');
const IssuedStatement = require('../../src/models/IssuedStatement');
const { getOrCreateSettings, invalidateSettings } = require('../../src/utils/settings');
const { seedLedgerTypes, seedGroupFunds, getLedgerTypes } = require('../../src/utils/ledgerTypes');
const { fridayOf, parseEatDate, toEatDateString } = require('../../src/utils/weekCycle');

let server;
let base;
let token;
let members;
let weeklyType;
let chaiType;

const api = (method, route, body) =>
  fetch(`${base}${route}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

const register = async () => (await api('GET', '/api/reports/receipts?limit=500')).json();

test.before(async () => {
  if (skip) return;

  await mongoose.connect(targetFor(TEST_DB), { serverSelectionTimeoutMS: 10000 });
  await mongoose.connection.dropDatabase();
  // The receipt number is unique and sparse, so the index has to exist for "no two payments share a
  // number" to mean anything here.
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));

  const settings = await getOrCreateSettings();
  settings.chamaName = 'Batch Receipts Chama';
  settings.cycleStartWeek = 92;
  settings.weeklyAmount = 1400;
  settings.chaiAmount = 100;
  settings.weekAnchorDate = fridayOf(new Date(Date.now() - 90 * 24 * 60 * 60 * 1000));
  await settings.save();
  invalidateSettings();

  await seedLedgerTypes();
  await seedGroupFunds();
  const types = await getLedgerTypes();
  weeklyType = types.weekly;
  chaiType = types.chai;
  assert.ok(weeklyType, 'the weekly contribution type should be seeded');
  assert.ok(chaiType, 'the tea type should be seeded');

  const admin = await User.create({
    name: 'Rehearsal Treasurer',
    email: 'batches@example.com',
    password: await bcrypt.hash('rehearsal-password', 10),
    role: 'super_admin',
    active: true,
  });
  token = jwt.sign({ id: String(admin._id), role: 'super_admin', scope: 'session' }, process.env.JWT_SECRET, {
    expiresIn: '1h',
  });

  members = await Member.create([
    { name: 'Alice Weekly', phone: '0715000001', regNumber: 'B/001', nationalId: '92000001', openingBalance: 0, joinDate: parseEatDate('2025-01-06') },
    { name: 'Brian Weekly', phone: '0715000002', regNumber: 'B/002', nationalId: '92000002', openingBalance: 0, joinDate: parseEatDate('2025-01-06') },
    { name: 'Cate Weekly', phone: '0715000003', regNumber: 'B/003', nationalId: '92000003', openingBalance: 0, joinDate: parseEatDate('2025-01-06') },
  ]);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (skip) return;
  server?.close();
  await mongoose.connection.dropDatabase().catch(() => {});
  await mongoose.disconnect();
});

// ---------------------------------------------------------------------------------
// A week collected in one go
// ---------------------------------------------------------------------------------

test('a dry run of the week collection promises receipts and writes nothing', { skip }, async () => {
  const res = await api('POST', '/api/ledger/collect-week', {
    weekNumber: 92,
    weeklyAmount: 1400,
    chaiAmount: 100,
    dryRun: true,
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.dryRun, true);
  assert.equal(body.posted, members.length);
  assert.deepEqual(body.receipts, { issued: 0, failed: 0 });
  assert.equal(await Contribution.countDocuments({}), 0, 'a dry run posts no payment');
  assert.equal(await IssuedReceipt.countDocuments({}), 0, 'and files no receipt');
});

test('collecting the week files one numbered receipt per row, and draws no statement', { skip }, async () => {
  const res = await api('POST', '/api/ledger/collect-week', {
    weekNumber: 92,
    weeklyAmount: 1400,
    chaiAmount: 100,
    method: 'cash',
    note: 'Week 92 collection',
  });
  const body = await res.json();
  assert.equal(res.status, 201, JSON.stringify(body));

  // Weekly and tea are two payments for every member, so two receipts each.
  const rows = members.length * 2;
  assert.equal(body.receipts.issued, rows, 'a receipt per payment');
  assert.equal(body.receipts.failed, 0);

  const filed = await IssuedReceipt.find({}).sort({ receiptNo: 1 });
  assert.equal(filed.length, rows);
  // Numbered from the start of the book, in the order the payments were written.
  assert.deepEqual(
    filed.map((row) => row.receiptNo),
    Array.from({ length: rows }, (_, i) => `R-${String(i + 1).padStart(5, '0')}`)
  );

  // The date printed is the week that was collected, not the day the batch was entered.
  const collected = toEatDateString(body.date);
  for (const row of filed) {
    assert.equal(toEatDateString(row.paidAt), collected, 'the receipt is dated the week it covers');
    assert.equal(row.chamaName, 'Batch Receipts Chama', 'the group is named as it stands');
    assert.ok(row.memberName, 'and the member it was issued to');
  }
  // The tea rows say tea, the weekly rows say which fund.
  assert.deepEqual(
    [...new Set(filed.map((row) => row.typeName))].sort(),
    [chaiType.name, weeklyType.name].sort()
  );

  // Nothing was drawn or mailed beside the receipts: a batch is not thirty-two statements.
  assert.equal(await IssuedStatement.countDocuments({}), 0, 'no statement is filed for a batch row');

  // And the register the Receipts tab reads has them all, with a page to download.
  const listed = await register();
  assert.equal(listed.total, rows);
  assert.equal(listed.receipts.filter((row) => row.memberName && row.downloadUrl).length, rows);
});

test('taking the week back out takes its receipts with it', { skip }, async () => {
  const res = await api('DELETE', '/api/ledger/collect-week?weekNumber=92');
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.removed, members.length * 2);
  assert.equal(body.receiptsRemoved, members.length * 2, 'the receipts go with the rows they acknowledge');
  assert.equal(await IssuedReceipt.countDocuments({}), 0);
  assert.equal((await register()).total, 0, 'the register no longer shows money the books do not hold');
});

// ---------------------------------------------------------------------------------
// A grid of cells typed in one go
// ---------------------------------------------------------------------------------

test('a grid of cells files a receipt per cell, and keeps the numbers it used', { skip }, async () => {
  const res = await api('POST', '/api/contributions/bulk', {
    method: 'cash',
    note: 'Weekly grid',
    entries: [
      { memberId: String(members[0]._id), typeId: String(weeklyType._id), amount: 1500 },
      { memberId: String(members[1]._id), typeId: String(weeklyType._id), amount: 900 },
    ],
  });
  const body = await res.json();
  assert.equal(res.status, 201, JSON.stringify(body));
  assert.equal(body.created, 2);
  assert.deepEqual(body.receipts, { issued: 2, failed: 0 });

  const filed = await IssuedReceipt.find({}).sort({ receiptNo: 1 });
  assert.equal(filed.length, 2);
  // The six numbers the cancelled week used are not handed out again, like a torn-out page.
  assert.deepEqual(filed.map((row) => row.receiptNo), ['R-00007', 'R-00008']);

  // Each receipt is the payment it acknowledges, and nothing else.
  for (const receipt of filed) {
    const payment = await Contribution.findById(receipt.contribution);
    assert.equal(payment.receiptNo, receipt.receiptNo, 'the paper and the payment carry the same number');
    assert.equal(payment.amount, receipt.amount);
    assert.equal(String(payment.memberId), String(receipt.member));
    assert.equal(receipt.typeName, weeklyType.name);
  }

  assert.equal(await IssuedStatement.countDocuments({}), 0, 'a grid draws no statements either');
  assert.equal((await register()).total, 2);
});
