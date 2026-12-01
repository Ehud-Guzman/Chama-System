// The payments that were already in the books when receipts arrived.
//
// A group keeps its ledger for a year, then gets receipts: every payment already logged has no number
// and no paper to show for it. This suite is that first run — the numbers go on in payment-date order,
// so the book reads like a book, each payment gets its page, and running it twice changes nothing the
// second time.
//
// Two things it pins down as firmly as the numbering itself: a number is never re-used or re-issued,
// and a payment already numbered keeps the number it has, because somebody may be holding the paper.
//
//   npm run test:integration
//   docker run -d --name chama-rehearsal -p 27017:27017 mongo:7
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-to-pass';

const URI = process.env.TEST_MONGO_URI || '';
const skip = URI
  ? false
  : 'needs a scratch MongoDB — run npm run test:integration (see the note at the top of this file)';

const TEST_DB = 'chama-rehearsal-receipt-backfill';
const targetFor = (name) => URI.replace(/\/[^/?]*(\?|$)/, `/${name}$1`);

if (URI && !/rehearsal|scratch|test/i.test(URI)) {
  throw new Error(
    `TEST_MONGO_URI (${URI}) does not look like a scratch database — refusing to run. ` +
      'Name it with "rehearsal", "scratch" or "test" in it.'
  );
}

const Member = require('../../src/models/Member');
const User = require('../../src/models/User');
const Contribution = require('../../src/models/Contribution');
const IssuedReceipt = require('../../src/models/IssuedReceipt');
const AuditLog = require('../../src/models/AuditLog');
const { getOrCreateSettings, invalidateSettings } = require('../../src/utils/settings');
const { seedLedgerTypes, getLedgerTypes } = require('../../src/utils/ledgerTypes');
const { parseEatDate, toEatDateString } = require('../../src/utils/weekCycle');
const { nextReceiptNo } = require('../../src/utils/receiptNumber');
const { backfillReceipts } = require('../../src/utils/receiptBackfill');

let weeklyType;
let admin;
let alice;
let brian;

// A payment written the way the books already hold it: straight into the collection, past the model's
// hook that would mint a number. That is exactly the state a year of pre-receipt payments is in.
const writeRaw = async (rows) => {
  const now = new Date();
  await Contribution.collection.insertMany(
    rows.map((row) => ({
      memberId: row.memberId,
      typeId: weeklyType._id,
      amount: row.amount,
      date: row.date,
      method: 'cash',
      note: row.note || '',
      loggedBy: admin._id,
      deleted: row.deleted === true,
      ...(row.receiptNo ? { receiptNo: row.receiptNo } : {}),
      createdAt: now,
      updatedAt: now,
    }))
  );
};

test.before(async () => {
  if (skip) return;

  await mongoose.connect(targetFor(TEST_DB), { serverSelectionTimeoutMS: 10000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));

  const settings = await getOrCreateSettings();
  settings.chamaName = 'Backfill Chama';
  await settings.save();
  invalidateSettings();

  await seedLedgerTypes();
  weeklyType = (await getLedgerTypes()).weekly;
  assert.ok(weeklyType, 'the weekly contribution type should be seeded');

  admin = await User.create({
    name: 'Rehearsal Treasurer',
    email: 'backfill@example.com',
    password: await bcrypt.hash('rehearsal-password', 10),
    role: 'super_admin',
    active: true,
  });

  [alice, brian] = await Member.create([
    { name: 'Alice Books', phone: '0716000001', regNumber: 'C/001', nationalId: '93000001', openingBalance: 0 },
    { name: 'Brian Books', phone: '0716000002', regNumber: 'C/002', nationalId: '93000002', openingBalance: 0 },
  ]);
});

test.after(async () => {
  if (skip) return;
  await mongoose.connection.dropDatabase().catch(() => {});
  await mongoose.disconnect();
});

// ---------------------------------------------------------------------------------
// The first run — on this group's books, and on the next group's
// ---------------------------------------------------------------------------------

test('a group that has never taken a payment has nothing to number and nothing to file', { skip }, async () => {
  // The next chama that installs this starts exactly here: the run has to be safe on an empty
  // ledger, because it will be pressed on day one by somebody following the deploy notes.
  const result = await backfillReceipts({ apply: true });
  assert.equal(result.existingNumbers, 0);
  assert.deepEqual(result.pending, []);
  assert.deepEqual(result.unfiled, []);
  assert.deepEqual(result.numbered, []);
  assert.deepEqual(result.receiptsFiled, []);
  assert.equal(result.refusal, '');
  assert.equal(result.chamaName, 'Backfill Chama', 'the run says whose books it was run on');
  assert.equal(await IssuedReceipt.countDocuments({}), 0);
});

test('payments that predate receipts are numbered oldest first, each with its page', { skip }, async () => {
  // Written out of order on purpose: the books hold them by the day the money came in, not by the
  // order they were typed in.
  await writeRaw([
    { memberId: alice._id, amount: 700, date: parseEatDate('2025-04-01'), note: 'April' },
    { memberId: brian._id, amount: 1400, date: parseEatDate('2025-03-15'), note: 'March' },
    { memberId: alice._id, amount: 1000, date: parseEatDate('2025-03-01'), note: 'February' },
  ]);

  const dry = await backfillReceipts({ apply: false });
  assert.deepEqual(dry.pending.map((row) => row.amount), [1000, 1400, 700], 'oldest first');
  assert.deepEqual(dry.unfiled, []);
  assert.equal(await Contribution.countDocuments({ receiptNo: { $exists: true } }), 0, 'a dry run numbers nothing');

  const run = await backfillReceipts({ apply: true });
  assert.deepEqual(run.numbered.map((row) => row.receiptNo), ['R-00001', 'R-00002', 'R-00003']);
  assert.deepEqual(run.numbered.map((row) => row.amount), [1000, 1400, 700], 'the oldest payment gets R-00001');
  assert.equal(run.receiptsFiled.length, 3);
  assert.deepEqual(run.failures, []);

  const filed = await IssuedReceipt.find({}).sort({ receiptNo: 1 }).lean();
  assert.equal(filed.length, 3, 'one page per payment');
  assert.equal(filed[0].memberName, 'Alice Books');
  assert.equal(filed[0].chamaName, 'Backfill Chama', 'the group is named as it stands today');
  assert.equal(toEatDateString(filed[0].paidAt), '2025-03-01', 'dated the day the money came in');
  assert.equal(filed[0].issuedBy, null, 'no name is put to a page filed from the books afterwards');
  // The paper and the payment it acknowledges carry the same number.
  for (const receipt of filed) {
    const payment = await Contribution.findById(receipt.contribution).lean();
    assert.equal(payment.receiptNo, receipt.receiptNo);
    assert.equal(payment.amount, receipt.amount);
  }

  // Every page filed is on the trail, credited to the account that owns the system — a receipt
  // nobody can be answerable for is the one thing an audit register must not contain.
  const trail = await AuditLog.find({ entityType: 'IssuedReceipt' }).lean();
  assert.equal(trail.length, 3);
  for (const entry of trail) {
    assert.equal(String(entry.performedBy), String(admin._id));
    assert.equal(entry.action, 'create');
  }
});

test('running it a second time changes nothing', { skip }, async () => {
  const again = await backfillReceipts({ apply: true });
  assert.deepEqual(again.pending, [], 'every payment is numbered');
  assert.deepEqual(again.unfiled, [], 'and every one of them has a page');
  assert.deepEqual(again.numbered, []);
  assert.deepEqual(again.receiptsFiled, []);
  assert.equal(await IssuedReceipt.countDocuments({}), 3, 'no second page for the same payment');
});

test('a payment numbered where it was written but never filed keeps its number', { skip }, async () => {
  // Exactly the state the batch write paths left behind: the number was minted with the payment, and
  // no page was ever filed for it.
  const receiptNo = await nextReceiptNo();
  await writeRaw([{ memberId: brian._id, amount: 900, date: parseEatDate('2025-05-02'), receiptNo }]);

  const dry = await backfillReceipts({ apply: false });
  assert.deepEqual(dry.pending, [], 'nothing to number');
  assert.deepEqual(dry.unfiled.map((row) => row.receiptNo), [receiptNo], 'but a page to file');

  const run = await backfillReceipts({ apply: true });
  assert.deepEqual(run.numbered, [], 'a payment with a number is never renumbered');
  const row = await IssuedReceipt.findOne({ receiptNo }).lean();
  assert.ok(row, 'the page is filed under the number it already had');
  assert.equal(toEatDateString(row.paidAt), '2025-05-02');
});

test('an older payment found after numbering began stops the numbering, unless it is forced', { skip }, async () => {
  // The state every group after the first one starts from: receipts were switched on, numbers were
  // handed out, and then a payment from before that turns up. Numbering it now cannot be done in date
  // order without renumbering paper somebody may be holding.
  await writeRaw([{ memberId: alice._id, amount: 500, date: parseEatDate('2024-06-01'), note: 'Found at the back' }]);

  // A numbered payment whose page was never filed — what the batch paths used to leave behind — so the
  // run has something to file while the numbering question is open.
  const torn = await IssuedReceipt.findOne({}).lean();
  await IssuedReceipt.deleteOne({ _id: torn._id });
  assert.equal(await IssuedReceipt.countDocuments({}), 3);

  // The dry run says it is going to stop, rather than saying it afterwards.
  const dry = await backfillReceipts({ apply: false });
  assert.match(dry.refusal, /already carry a receipt number/, 'the dry run reports the refusal');

  const refused = await backfillReceipts({ apply: true });
  assert.match(refused.refusal, /already carry a receipt number/);
  assert.deepEqual(refused.numbered, [], 'no number is written on a refusal');
  assert.equal(
    await Contribution.countDocuments({ note: 'Found at the back', receiptNo: { $exists: true } }),
    0,
    'the older payment is left as it was'
  );
  // The pages are a separate job and are still filed: a number with nothing behind it is the gap this
  // command exists to close, and it does not depend on how the old payments are numbered.
  assert.equal(refused.receiptsFiled.length, 1, 'the page that was missing is filed anyway');
  assert.equal(await IssuedReceipt.countDocuments({}), 4);
  assert.ok(await IssuedReceipt.findOne({ receiptNo: torn.receiptNo }).lean(), 'and under its own number');

  const forced = await backfillReceipts({ apply: true, force: true });
  assert.deepEqual(forced.numbered.map((row) => row.receiptNo), ['R-00005'], 'it continues after the last number');
  assert.equal(forced.receiptsFiled.length, 1);
  const row = await IssuedReceipt.findOne({ receiptNo: 'R-00005' }).lean();
  assert.equal(toEatDateString(row.paidAt), '2024-06-01', 'still dated the day the money came in');
  assert.equal(await IssuedReceipt.countDocuments({}), 5);
});

test('a payment logged after the books were numbered is numbered without a decision', { skip }, async () => {
  // What a live group hits between two runs of this command: one more payment, newer than every number
  // already handed out. Nothing about it is out of date order, so nothing should stop - and the office
  // should not have to read a warning about renumbering paper to get one payment filed.
  await writeRaw([{ memberId: alice._id, amount: 800, date: parseEatDate('2025-06-10'), note: 'After the sweep' }]);

  const dry = await backfillReceipts({ apply: false });
  assert.equal(dry.refusal, '', 'no decision to make: it is newer than the newest number on the books');
  assert.equal(dry.pending.length, 1, 'one payment waiting for a number');

  const run = await backfillReceipts({ apply: true });
  assert.equal(run.refusal, '');
  assert.deepEqual(run.numbered.map((row) => row.receiptNo), ['R-00006'], 'it takes the next number');
  assert.equal(run.receiptsFiled.length, 1);
  assert.equal(await IssuedReceipt.countDocuments({}), 6);
});

test('money taken back out of the books is left unnumbered', { skip }, async () => {
  await writeRaw([{ memberId: alice._id, amount: 300, date: parseEatDate('2025-02-01'), note: 'Mistake', deleted: true }]);

  const run = await backfillReceipts({ apply: true });
  assert.deepEqual(run.pending, [], 'a deleted payment is not pending');
  assert.deepEqual(run.unfiled, []);
  const row = await Contribution.findOne({ note: 'Mistake' }).lean();
  assert.ok(!row.receiptNo, 'nobody is handed a receipt for money the books gave back');
  assert.equal(await IssuedReceipt.countDocuments({}), 6);
});

