// What a payment leaves behind, end to end: the numbered receipt, the statement filed beside it, the
// statement emailed to the member, and the register's own answers about both.
//
// This is worth a real server and a real database because these are the documents that leave the
// building. A receipt is quoted over the phone and argued about at a meeting; a statement is
// attached to an email the member may keep for years. What only the whole path can prove is that the
// number on the paper is the number in the register, that the receipt still says what it said when
// the payment is later corrected, and that "send to everybody" reaches the members it names and
// reports the ones it could not.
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

const URI = process.env.TEST_MONGO_URI || '';
const skip = URI
  ? false
  : 'needs a scratch MongoDB — run npm run test:integration (see the note at the top of this file)';

const TEST_DB = 'chama-rehearsal-payment-documents';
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
const { fridayOf, parseEatDate } = require('../../src/utils/weekCycle');

let server;
let base;
let token;
let mary;
let nick;
let weeklyType;
let admin;

// The mail provider, faked at the door: the send is real (the app builds the message, files the
// document and records the outcome), the network is not. Nothing in this suite can reach a mailbox.
const sent = [];
let realFetch;

const api = (method, route, body) =>
  fetch(`${base}${route}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

async function download(route) {
  const res = await api('GET', route);
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, type: res.headers.get('content-type'), length: res.headers.get('content-length'), buffer };
}

// The statement's email is started and not waited for (controllers/contributionDocuments), so the
// assertion is on the register settling rather than on the response that started it.
async function waitFor(check, { tries = 60, pause = 100 } = {}) {
  for (let i = 0; i < tries; i += 1) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
  return null;
}

const payments = (memberId, body = {}) =>
  api('POST', `/api/ledger/members/${memberId}/log`, {
    kind: 'weekly',
    amount: 1400,
    method: 'mobile',
    date: new Date(Date.now() - 60 * 60 * 1000).toISOString().slice(0, 10),
    ...body,
  });

test.before(async () => {
  if (skip) return;

  await mongoose.connect(targetFor(TEST_DB), { serverSelectionTimeoutMS: 10000 });
  await mongoose.connection.dropDatabase();
  // The receipt number is unique and sparse, so the index has to exist for the assertion that no two
  // payments share one to mean anything.
  await Promise.all(Object.values(mongoose.models).map((model) => model.syncIndexes()));

  const settings = await getOrCreateSettings();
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
  assert.ok(weeklyType, 'the weekly contribution type should be seeded');

  admin = await User.create({
    name: 'Rehearsal Treasurer',
    email: 'documents@example.com',
    password: await bcrypt.hash('rehearsal-password', 10),
    role: 'super_admin',
    active: true,
  });
  token = jwt.sign({ id: String(admin._id), role: 'super_admin', scope: 'session' }, process.env.JWT_SECRET, {
    expiresIn: '1h',
  });

  [mary, nick] = await Member.create([
    {
      name: 'Mary Mailed',
      phone: '0714000001',
      regNumber: 'D/001',
      nationalId: '91000001',
      openingBalance: 0,
      joinDate: parseEatDate('2025-01-06'),
      email: 'mary@example.com',
    },
    {
      name: 'Nick NoMail',
      phone: '0714000002',
      regNumber: 'D/002',
      nationalId: '91000002',
      openingBalance: 0,
      joinDate: parseEatDate('2025-01-06'),
    },
  ]);

  // Mail is on for this suite, through a stand-in provider: the automatic statement that follows a
  // payment then has something to talk to without a mailbox anywhere.
  process.env.STATEMENT_EMAILS = '';
  process.env.MAIL_API_PROVIDER = 'brevo';
  process.env.MAIL_API_KEY = 'test-key';
  process.env.MAIL_FROM = 'Chama <chama@example.test>';
  delete process.env.SMTP_HOST;

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('https://api.brevo.com/')) {
      sent.push({ url: String(url), body: JSON.parse(options.body) });
      return { ok: true, status: 201, text: async () => JSON.stringify({ messageId: '<test@brevo>' }) };
    }
    return realFetch(url, options);
  };
});

test.after(async () => {
  if (skip) return;
  globalThis.fetch = realFetch;
  server?.close();
  delete process.env.MAIL_API_PROVIDER;
  delete process.env.MAIL_API_KEY;
  delete process.env.MAIL_FROM;
  delete process.env.STATEMENT_EMAILS;
  await mongoose.connection.dropDatabase().catch(() => {});
  await mongoose.disconnect();
});

// ---------------------------------------------------------------------------------
// The receipt a payment is acknowledged with
// ---------------------------------------------------------------------------------

test('logging a payment issues a numbered receipt and files it on the register', { skip }, async () => {
  const res = await payments(mary._id);
  const body = await res.json();
  assert.equal(res.status, 201, JSON.stringify(body));

  // The number is the payment's own, minted where the payment was written.
  assert.match(String(body.entry.receiptNo), /^R-\d{5}$/, 'a payment should carry a receipt number');
  assert.equal(body.issued.receipt.receiptNo, body.entry.receiptNo, 'the register and the payment must agree');
  assert.equal(body.issued.receipt.amount, 1400);
  assert.equal(body.issued.receipt.memberName, 'Mary Mailed');
  assert.equal(body.issued.receipt.typeName, weeklyType.name);
  // The statement filed beside it is the whole book, which is what a statement issued with a payment
  // covers: where he stands now.
  assert.equal(body.issued.statement.periodLabel, 'Everything to date');
  assert.match(body.issued.statement.note, new RegExp(`receipt ${body.entry.receiptNo}`));

  // And it is on the register, findable by the number somebody would read out over the phone.
  const list = await api('GET', `/api/reports/receipts?q=${body.entry.receiptNo}`);
  const register = await list.json();
  assert.equal(list.status, 200);
  assert.equal(register.receipts.length, 1);
  assert.equal(register.receipts[0].receiptNo, body.entry.receiptNo);
  assert.equal(register.receipts[0].memberName, 'Mary Mailed');
  assert.equal(register.receipts[0].downloadUrl, `/api/reports/receipts/${register.receipts[0].id}/pdf`);
});

test('the receipt downloads as a real PDF, and its size is announced', { skip }, async () => {
  const list = await (await api('GET', '/api/reports/receipts')).json();
  const row = list.receipts[0];
  const pdf = await download(row.downloadUrl);

  assert.equal(pdf.status, 200);
  assert.match(pdf.type, /application\/pdf/);
  assert.equal(pdf.buffer.subarray(0, 4).toString(), '%PDF');
  assert.ok(pdf.buffer.length > 2000, 'a receipt this thin is a failure page');
  // The header has to be the length of what follows. It was `undefined` once, which is how a browser
  // ends up waiting on a download it was told nothing about.
  assert.equal(String(pdf.length), String(pdf.buffer.length));
});

test('the statement filed with the payment downloads as the bytes that were filed', { skip }, async () => {
  const body = await (await payments(mary._id, { amount: 500, method: 'cash' })).json();
  const pdf = await download(body.issued.statement.downloadUrl);

  assert.equal(pdf.status, 200);
  assert.equal(pdf.buffer.subarray(0, 4).toString(), '%PDF');
  assert.equal(String(pdf.length), String(pdf.buffer.length), 'Content-Length must be the stored length');
  assert.equal(body.issued.statement.size, pdf.buffer.length, 'the register records the size it hands back');
});

test('the statement is emailed to the member, and the register records the send', { skip }, async () => {
  const before = sent.length;
  const body = await (await payments(mary._id, { amount: 1400, method: 'mobile' })).json();

  const mailed = await waitFor(async () => {
    const row = await IssuedStatement.findById(body.issued.statement.id).lean();
    return row && row.email && row.email.status === 'sent' ? row : null;
  });

  assert.ok(mailed, 'the statement should have been emailed after the payment');
  assert.equal(mailed.email.to, 'mary@example.com');
  assert.equal(mailed.email.attempts, 1);

  assert.equal(sent.length, before + 1, 'one payment is one statement, one email');
  const message = sent[sent.length - 1].body;
  assert.ok(
    (message.to || []).some((person) => person.email === 'mary@example.com'),
    'the address on his record should be the one written to'
  );
  assert.equal(message.attachment.length, 1, 'the statement travels with the email');
  assert.equal(message.attachment[0].name, mailed.fileName);
});

// ---------------------------------------------------------------------------------
// The number is the payment's, once
// ---------------------------------------------------------------------------------

test('a corrected payment keeps the number it was given, and the receipt keeps its figures', { skip }, async () => {
  const created = await (await payments(mary._id, { amount: 700 })).json();
  const receiptNo = created.entry.receiptNo;

  // The amount is corrected afterwards — the ordinary reason to edit a payment at all.
  const patch = await api('PATCH', `/api/contributions/${created.entry._id}`, { amount: 900 });
  const after = await patch.json();
  assert.equal(patch.status, 200, JSON.stringify(after));
  assert.equal(after.contribution.amount, 900);
  assert.equal(after.contribution.receiptNo, receiptNo, 'renumbering a receipt somebody may be holding');

  // The receipt on the register still says what it said when it was issued.
  const register = await (await api('GET', `/api/reports/receipts?q=${receiptNo}`)).json();
  assert.equal(register.receipts.length, 1);
  assert.equal(register.receipts[0].amount, 700, 'the receipt is a snapshot, not a live view of the payment');
});

test('the contributions endpoint issues the same two documents as the ledger screen', { skip }, async () => {
  const res = await api('POST', '/api/contributions', {
    memberId: String(mary._id),
    typeId: String(weeklyType._id),
    amount: 1400,
    method: 'cash',
    date: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString().slice(0, 10),
    clientRequestId: 'rehearsal-contributions-endpoint',
  });
  const body = await res.json();
  assert.equal(res.status, 201, JSON.stringify(body));
  assert.match(String(body.contribution.receiptNo), /^R-\d{5}$/);
  assert.equal(body.issued.receipt.receiptNo, body.contribution.receiptNo);
  assert.ok(body.issued.statement.id);

  // A replay resolves to the same payment and issues nothing new: a retried request must not file a
  // second receipt for money that arrived once.
  const replay = await api('POST', '/api/contributions', {
    memberId: String(mary._id),
    typeId: String(weeklyType._id),
    amount: 1400,
    method: 'cash',
    clientRequestId: 'rehearsal-contributions-endpoint',
  });
  const again = await replay.json();
  assert.equal(replay.status, 200);
  assert.equal(again.replay, true);
  assert.equal(again.contribution.receiptNo, body.contribution.receiptNo);
  const count = await IssuedReceipt.countDocuments({ contribution: body.contribution._id });
  assert.equal(count, 1, 'one payment, one receipt');
});

// ---------------------------------------------------------------------------------
// A payment taken back out takes its receipt with it
// ---------------------------------------------------------------------------------

test('deleting a payment takes its receipt out of the register, and says what it took', { skip }, async () => {
  const created = await (await payments(nick._id, { amount: 500 })).json();
  const receiptNo = created.entry.receiptNo;
  assert.equal(await IssuedReceipt.countDocuments({ contribution: created.entry._id }), 1);

  const res = await api('DELETE', `/api/contributions/${created.entry._id}`);
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.receiptsRemoved, 1, 'the delete reports the receipt it took with it');

  // The number stays spent — a receipt is torn out of the book, never re-used — but the register no
  // longer shows a receipt for money the books have given back. The same rule as a cancelled week and
  // an undone repayment.
  assert.equal(await IssuedReceipt.countDocuments({ contribution: created.entry._id }), 0);
  const register = await (await api('GET', `/api/reports/receipts?q=${receiptNo}`)).json();
  assert.equal(register.receipts.length, 0, 'nothing is left on the register for the reversed money');

  // And the number it used is not handed out again: the next payment continues after it.
  const next = await (await payments(nick._id, { amount: 500 })).json();
  assert.notEqual(next.entry.receiptNo, receiptNo);
  assert.ok(next.entry.receiptNo > receiptNo, 'the book moves forward even where a number was spent');
});

// ---------------------------------------------------------------------------------
// A member who cannot be emailed
// ---------------------------------------------------------------------------------

test('a member with no address still gets both documents, and the register says why he was not emailed', { skip }, async () => {
  const body = await (await payments(nick._id)).json();
  assert.equal(body.issued.receipt.memberName, 'Nick NoMail');
  assert.ok(body.issued.statement.id, 'the statement must be filed whether or not it can be sent');
  assert.equal(body.issued.email.status, 'not_sent');
  assert.match(body.issued.email.error, /no usable email address/);

  // Filed before the send was ever attempted, so a refused send never costs the document.
  const row = await IssuedStatement.findById(body.issued.statement.id).lean();
  assert.equal(row.email.status, 'not_sent');
  assert.match(row.email.error, /no usable email address/);
});

// ---------------------------------------------------------------------------------
// Sending a statement to everybody
// ---------------------------------------------------------------------------------

test('the recipients list says who a batch would reach, and who it could not', { skip }, async () => {
  const res = await api('GET', '/api/reports/statements/recipients?range=this-year');
  const body = await res.json();
  assert.equal(res.status, 200);

  assert.equal(body.total, 2);
  assert.equal(body.mailable, 1, 'only the member with an address can be emailed');
  assert.equal(body.filedOnly, 1);
  assert.equal(body.limit, 25);

  const byName = Object.fromEntries(body.members.map((row) => [row.name, row]));
  assert.equal(byName['Mary Mailed'].mailed, true);
  assert.equal(byName['Mary Mailed'].email, 'mary@example.com');
  assert.equal(byName['Nick NoMail'].mailed, false);
  assert.match(byName['Nick NoMail'].reason, /no usable email address/);
  // The period is resolved by the server, so the screen can say what the statements will cover.
  assert.match(String(body.period.label), /^\d{4}-01-01 to /);
});

test('a batch issues and sends a statement for a period to the members it names', { skip }, async () => {
  const before = sent.length;
  const res = await api('POST', '/api/reports/statements/bulk', {
    memberIds: [String(mary._id), String(nick._id)],
    period: { range: 'this-year' },
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));

  assert.equal(body.totals.asked, 2);
  assert.equal(body.totals.issued, 2, 'both members have a statement on the register afterwards');
  assert.equal(body.totals.emailed, 1);
  assert.equal(body.totals.notEmailed, 1);
  assert.equal(body.totals.failed, 0);

  const statuses = Object.fromEntries(body.results.map((row) => [row.name, row.status]));
  assert.equal(statuses['Mary Mailed'], 'sent');
  assert.equal(statuses['Nick NoMail'], 'not_sent');
  assert.equal(sent.length, before + 1);

  // The statement is filed under the period that was asked for, not the whole book.
  const maryRow = body.results.find((row) => row.name === 'Mary Mailed');
  assert.match(String(maryRow.statement.periodLabel), /^\d{4}-01-01 to /);
  assert.match(body.sentence, /2 statements filed · 1 emailed · 1 filed without an email/);
});

test('a batch with nobody named goes to everybody active', { skip }, async () => {
  const res = await api('POST', '/api/reports/statements/bulk', {});
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  assert.equal(body.totals.asked, 2);
  assert.equal(body.totals.issued, 2);
  assert.equal(body.period, null, 'the default is the whole book, exactly as a download with no period');
  assert.equal(
    body.results.find((row) => row.name === 'Mary Mailed').statement.periodLabel,
    'Everything to date'
  );
});

test('a batch larger than one request allows is refused, not quietly trimmed', { skip }, async () => {
  const ids = Array.from({ length: 26 }, () => String(new mongoose.Types.ObjectId()));
  const res = await api('POST', '/api/reports/statements/bulk', { memberIds: ids });
  const body = await res.json();
  assert.equal(res.status, 400);
  assert.match(body.message, /no more than 25/);
  assert.match(body.message, /26/);
});

test('a period the server cannot understand is refused before a single document is drawn', { skip }, async () => {
  const before = await IssuedStatement.countDocuments();
  const res = await api('POST', '/api/reports/statements/bulk', { period: { from: '2026-02-31' } });
  assert.equal(res.status, 400);
  assert.equal(await IssuedStatement.countDocuments(), before);
});

test('a secretary can neither read the registers nor send a statement', { skip }, async () => {
  const secretary = await User.create({
    name: 'Rehearsal Secretary',
    email: 'secretary@example.com',
    password: await bcrypt.hash('rehearsal-password', 10),
    role: 'secretary',
    active: true,
  });
  const pass = jwt.sign(
    { id: String(secretary._id), role: 'secretary', scope: 'session' },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );

  const asSecretary = (method, route, body) =>
    fetch(`${base}${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${pass}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });

  for (const [method, route, body] of [
    ['GET', '/api/reports/receipts', undefined],
    ['GET', '/api/reports/statements/recipients', undefined],
    ['POST', '/api/reports/statements/bulk', {}],
  ]) {
    const res = await asSecretary(method, route, body);
    assert.equal(res.status, 403, `${method} ${route} should not be open to a secretary`);
  }
  // And he cannot log the payment that would issue one either: money is finance's.
  const logged = await asSecretary('POST', `/api/ledger/members/${mary._id}/log`, {
    kind: 'weekly',
    amount: 1400,
    method: 'cash',
  });
  assert.equal(logged.status, 403);
});

