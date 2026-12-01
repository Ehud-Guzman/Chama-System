// The receipts sweep, pressed from the Control Room instead of typed in a terminal.
//
// The command is the better way to run it when there is a terminal open. This is for the case where
// there is not — a host with no shell, or a line that drops halfway through a run — so the same sweep
// is reachable over HTTP, on the server, next to the database, by the one account allowed to reach it.
//
// What this pins down: the look writes nothing; the run is the super admin's alone and asks for the
// password again; it numbers oldest first and files a page for each; it never renumbers a receipt
// somebody may be holding; and the second press does nothing at all.
//
//   npm run test:integration
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-to-pass';

const URI = process.env.TEST_MONGO_URI || '';
const skip = URI
  ? false
  : 'needs a scratch MongoDB — run npm run test:integration (see the note at the top of this file)';

const TEST_DB = `chama-rehearsal-receipts-room-${process.pid}`;
const targetFor = (name) => URI.replace(/\/[^/?]*(\?|$)/, `/${name}$1`);

if (URI && !/rehearsal|scratch|test/i.test(URI)) {
  throw new Error(
    `TEST_MONGO_URI (${URI}) does not look like a scratch database — refusing to run. ` +
      'Name it with "rehearsal", "scratch" or "test" in it.'
  );
}

const app = require('../../src/app');
const User = require('../../src/models/User');
const Member = require('../../src/models/Member');
const Contribution = require('../../src/models/Contribution');
const IssuedReceipt = require('../../src/models/IssuedReceipt');
const AuditLog = require('../../src/models/AuditLog');
const { getOrCreateSettings, invalidateSettings } = require('../../src/utils/settings');
const { seedLedgerTypes, getLedgerTypes } = require('../../src/utils/ledgerTypes');
const { parseEatDate, toEatDateString } = require('../../src/utils/weekCycle');

const PASSWORD = 'rehearsal-password1';

let server;
let base;
let superId;
let tokens = {};
let weeklyType;
let alice;
let brian;
let deletedOne;

const sign = (id, role) => jwt.sign({ id, role, scope: 'session' }, process.env.JWT_SECRET, { expiresIn: '1h' });

const call = async (method, route, { body, token } = {}) => {
  const res = await fetch(`${base}${route}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

// A payment written the way the books already hold it: straight into the collection, past the hook
// that would mint a number. That is exactly the state the sweep exists for.
const writeRaw = async (rows) => {
  const now = new Date();
  const written = await Contribution.collection.insertMany(
    rows.map((row) => ({
      memberId: row.memberId,
      typeId: weeklyType._id,
      amount: row.amount,
      date: row.date,
      method: 'cash',
      note: '',
      loggedBy: superId,
      deleted: row.deleted === true,
      ...(row.receiptNo ? { receiptNo: row.receiptNo } : {}),
      createdAt: now,
      updatedAt: now,
    }))
  );
  // The driver hands back a map keyed by index, not an array.
  return Object.values(written.insertedIds);
};

const numbered = () => Contribution.countDocuments({ receiptNo: { $exists: true, $nin: [null, ''] } });

test.before(async () => {
  if (skip) return;

  await mongoose.connect(targetFor(TEST_DB), { serverSelectionTimeoutMS: 10000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));

  const settings = await getOrCreateSettings();
  settings.chamaName = 'Control Room Chama';
  await settings.save();
  invalidateSettings();

  await seedLedgerTypes();
  weeklyType = (await getLedgerTypes()).weekly;
  assert.ok(weeklyType, 'the weekly contribution type should be seeded');

  const hash = await bcrypt.hash(PASSWORD, 10);
  const make = (name, role) =>
    User.create({ name, email: `${role}@example.com`, password: hash, role, active: true });
  const sup = await make('Super Admin', 'super_admin');
  const adm = await make('Plain Admin', 'admin');
  const tre = await make('The Treasurer', 'treasurer');
  superId = sup._id;
  tokens = {
    super: sign(sup._id, 'super_admin'),
    admin: sign(adm._id, 'admin'),
    treasurer: sign(tre._id, 'treasurer'),
  };

  [alice, brian] = await Member.create([
    { name: 'Alice Books', phone: '0716100001', regNumber: 'C/001', nationalId: '94000001', openingBalance: 0 },
    { name: 'Brian Books', phone: '0716100002', regNumber: 'C/002', nationalId: '94000002', openingBalance: 0 },
  ]);

  // Three payments with no number, entered out of date order on purpose, and one that was taken back
  // out of the books — which the sweep must not touch at all.
  await writeRaw([
    { memberId: alice._id, amount: 500, date: parseEatDate('2026-11-05') },
    { memberId: brian._id, amount: 700, date: parseEatDate('2026-11-01') },
    { memberId: alice._id, amount: 600, date: parseEatDate('2026-11-09') },
  ]);
  const [gone] = await writeRaw([
    { memberId: brian._id, amount: 900, date: parseEatDate('2026-11-03'), deleted: true },
  ]);
  deletedOne = gone;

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

// --- who may look, and what looking does ---------------------------------------------------------

test('only the super admin can look, and looking writes nothing', { skip }, async () => {
  for (const role of ['admin', 'treasurer']) {
    const refused = await call('GET', '/api/superadmin/receipts/backfill', { token: tokens[role] });
    assert.equal(refused.status, 403, role);
  }

  const { status, body } = await call('GET', '/api/superadmin/receipts/backfill', { token: tokens.super });
  assert.equal(status, 200);
  assert.equal(body.pending.count, 3, 'the three payments with no number, and not the deleted one');
  assert.equal(body.unfiled.count, 0);
  assert.equal(body.existingNumbers, 0);
  assert.equal(body.numbered, 0);
  assert.equal(body.receiptsFiled, 0);
  assert.equal(body.refusal, '');

  // The look is a read: nothing numbered, nothing filed, and the range shown is the payments' own
  // dates rather than the day somebody pressed it.
  assert.equal(await numbered(), 0);
  assert.equal(await IssuedReceipt.countDocuments({}), 0);
  assert.equal(toEatDateString(body.pending.oldest), '2026-11-01');
  assert.equal(toEatDateString(body.pending.newest), '2026-11-09');
  assert.equal(body.pending.sample.length, 3);
});

test('the run refuses without the password, and refuses everyone but the super admin', { skip }, async () => {
  const missing = await call('POST', '/api/superadmin/receipts/backfill', { token: tokens.super, body: {} });
  assert.equal(missing.status, 400);

  const wrong = await call('POST', '/api/superadmin/receipts/backfill', {
    token: tokens.super,
    body: { password: 'not-the-password' },
  });
  assert.equal(wrong.status, 403);
  assert.equal(wrong.body.code, 'bad_password');

  const other = await call('POST', '/api/superadmin/receipts/backfill', {
    token: tokens.treasurer,
    body: { password: PASSWORD },
  });
  assert.equal(other.status, 403);

  // A refused request wrote nothing.
  assert.equal(await numbered(), 0);
  assert.equal(await IssuedReceipt.countDocuments({}), 0);
});

// --- the run -------------------------------------------------------------------------------------

test('the run numbers them oldest first and files a page for each', { skip }, async () => {
  const { status, body } = await call('POST', '/api/superadmin/receipts/backfill', {
    token: tokens.super,
    body: { password: PASSWORD },
  });
  assert.equal(status, 200);
  assert.equal(body.ok, true, JSON.stringify(body.failures));
  assert.equal(body.numbered, 3);
  assert.equal(body.receiptsFiled, 3);
  assert.deepEqual(body.failures, []);
  assert.equal(body.pending.count, 0);

  // Numbered in payment-date order, however they were entered: R-00001 is the oldest payment, not the
  // luckiest.
  const rows = await Contribution.find({ deleted: false }).sort({ date: 1 }).lean();
  assert.deepEqual(
    rows.map((row) => row.receiptNo),
    ['R-00001', 'R-00002', 'R-00003']
  );

  // Every number has its page, and the page carries the day the money came in rather than the day the
  // sweep ran.
  const receipts = await IssuedReceipt.find({}).lean();
  assert.equal(receipts.length, 3);
  for (const row of rows) {
    const page = receipts.find((receipt) => String(receipt.contribution) === String(row._id));
    assert.ok(page, `a page for ${row.receiptNo}`);
    assert.equal(page.receiptNo, row.receiptNo);
    assert.equal(toEatDateString(page.paidAt), toEatDateString(row.date));
    assert.equal(page.issuedBy, null, 'nobody is named as having stood at the counter');
    assert.equal(page.chamaName, 'Control Room Chama');
  }

  // The money that was taken back out of the books was left alone: no number, no page.
  const gone = await Contribution.findById(deletedOne).lean();
  assert.equal(gone.receiptNo, undefined);

  // The trail says who pressed it: one entry for the sweep, and one for each page filed.
  const sweep = await AuditLog.findOne({ entityType: 'System', 'after.action': 'receipts-backfill' }).lean();
  assert.ok(sweep, 'the run is audited as a whole');
  assert.equal(String(sweep.performedBy), String(superId));
  assert.equal(sweep.after.numbered, 3);
  assert.equal(await AuditLog.countDocuments({ entityType: 'IssuedReceipt', performedBy: superId }), 3);
});

test('the panel is quiet afterwards, and pressing it again changes nothing', { skip }, async () => {
  const look = await call('GET', '/api/superadmin/receipts/backfill', { token: tokens.super });
  assert.equal(look.body.pending.count, 0);
  assert.equal(look.body.unfiled.count, 0);
  assert.equal(look.body.existingNumbers, 3);

  const again = await call('POST', '/api/superadmin/receipts/backfill', {
    token: tokens.super,
    body: { password: PASSWORD },
  });
  assert.equal(again.status, 200);
  assert.equal(again.body.numbered, 0, 'a number is never issued twice');
  assert.equal(again.body.receiptsFiled, 0, 'a page is never filed twice');
  assert.equal(again.body.existingNumbers, 3);
  assert.equal(await numbered(), 3);
  assert.equal(await IssuedReceipt.countDocuments({}), 3);
});

test('a number with no page gets its page, and keeps its number', { skip }, async () => {
  // The state the old write paths left behind: numbered where it was written, never filed.
  const [held] = await writeRaw([
    { memberId: brian._id, amount: 800, date: parseEatDate('2026-11-12'), receiptNo: 'R-00099' },
  ]);

  const look = await call('GET', '/api/superadmin/receipts/backfill', { token: tokens.super });
  assert.equal(look.body.pending.count, 0, 'it has a number, so it is not unnumbered');
  assert.equal(look.body.unfiled.count, 1);
  assert.equal(look.body.unfiled.sample[0].receiptNo, 'R-00099');

  const run = await call('POST', '/api/superadmin/receipts/backfill', {
    token: tokens.super,
    body: { password: PASSWORD },
  });
  assert.equal(run.status, 200);
  assert.equal(run.body.numbered, 0, 'a receipt somebody may be holding is never renumbered');
  assert.equal(run.body.receiptsFiled, 1);

  const row = await Contribution.findById(held).lean();
  assert.equal(row.receiptNo, 'R-00099');
  assert.equal(await IssuedReceipt.countDocuments({ contribution: held }), 1);

  const quiet = await call('GET', '/api/superadmin/receipts/backfill', { token: tokens.super });
  assert.equal(quiet.body.unfiled.count, 0);
});
