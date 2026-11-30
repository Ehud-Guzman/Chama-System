// The attendance register at the end of the wire (GET /api/members/attendance-register).
//
// The page itself is covered by test/attendanceRegister.test.js, which draws it from rows handed
// straight to the renderer. What is only true through the real endpoint is who the page leaves out
// (a resigned member by the query, a member off the roll by the rule that builds the rows), the
// meeting date the office asks for, and the role gate: the register carries ID numbers, so it is only
// for the three roles that keep the register.
//
//   npm run test:integration
// This suite reads the page's text back out of the PDF, which only works in the standard fonts (an embedded font stores
// glyph numbers, not characters). The embedded font is covered in test/pdfFonts.test.js.
process.env.PDF_FONTS = 'standard';

const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-long-enough-to-pass';

const URI = process.env.TEST_MONGO_URI || '';
const skip = URI
  ? false
  : 'needs a scratch MongoDB — run npm run test:integration (see the note at the top of this file)';

const TEST_DB = 'chama-rehearsal-attendance-register';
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
const { getOrCreateSettings } = require('../../src/utils/settings');

let server;
let base;
const tokens = {};

// What the page says. pdfkit deflates each content stream and writes every string as hex inside a
// TJ array, so reading it back is inflating the streams and decoding the hex.
//
// Each stream is walked from its own "stream" keyword to the next "endstream", one at a time: a
// binary stream (the letterhead's image) can fail to inflate or even end in a place this reader does
// not expect, and pairing matches up front let one bad stream swallow the page's text with it.
function pdfText(buffer) {
  const raw = buffer.toString('latin1');
  const lines = [];
  for (const start of [...raw.matchAll(/stream\r?\n/g)].map((m) => m.index + m[0].length)) {
    const end = raw.indexOf('endstream', start);
    if (end < 0) continue;
    let content;
    try {
      content = zlib.inflateSync(Buffer.from(raw.slice(start, end), 'latin1')).toString('latin1');
    } catch {
      continue; // not a content stream (a font or an image)
    }
    for (const match of content.matchAll(/\[((?:<[0-9a-fA-F]*>|\s|-?\d+(?:\.\d+)?)*)\]\s*TJ/g)) {
      let line = '';
      for (const hex of match[1].matchAll(/<([0-9a-fA-F]*)>/g)) {
        line += Buffer.from(hex[1], 'hex').toString('latin1');
      }
      lines.push(line);
    }
  }
  return lines.join('\n');
}

async function printRegister(who, query = '') {
  const res = await fetch(`${base}/api/members/attendance-register${query}`, {
    headers: tokens[who] ? { Authorization: `Bearer ${tokens[who]}` } : {},
  });
  // Read once: the body is a PDF on success and JSON on a refusal, and reading it twice throws.
  const buffer = Buffer.from(await res.arrayBuffer());
  return {
    res,
    status: res.status,
    buffer,
    text: res.status === 200 ? pdfText(buffer) : '',
    json: () => JSON.parse(buffer.toString('utf8')),
  };
}

test.before(async () => {
  if (skip) return;

  await mongoose.connect(targetFor(TEST_DB), { serverSelectionTimeoutMS: 10000 });
  await mongoose.connection.dropDatabase();
  await getOrCreateSettings();

  await User.create([
    {
      name: 'Register Treasurer',
      email: 'attendance-treasurer@example.com',
      password: await bcrypt.hash('rehearsal-password', 10),
      role: 'treasurer',
      active: true,
    },
    {
      name: 'Register Secretary',
      email: 'attendance-secretary@example.com',
      password: await bcrypt.hash('rehearsal-password', 10),
      role: 'secretary',
      active: true,
    },
  ]);

  await Member.create([
    { name: 'Wanjiru Mwangi', phone: '0722000111', regNumber: 'E/001', nationalId: '24681357' },
    { name: 'Peter Otieno', phone: '0733000222', regNumber: 'E/002', nationalId: '13572468' },
    // Three who are not expected at the meeting, for three different reasons: one who has left, one
    // the office has taken off the roll without him leaving (still a member, still contributing),
    // and one whose ID the office has not filled in yet (he is expected, so his line is printed —
    // that is how the office sees it).
    { name: 'Left Last Year', phone: '0744000333', regNumber: 'E/003', active: false },
    { name: 'No Id Yet', phone: '0755000444', regNumber: 'E/004' },
    { name: 'Off The Roll', phone: '0766000555', regNumber: 'E/005', attendanceRoll: false },
    // The line the office signs off under: first in the alphabet, last on the register.
    { name: 'Achieng Foot', phone: '0777000666', regNumber: 'E/006', attendanceRollLast: true },
  ]);

  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  for (const [who, email] of [
    ['treasurer', 'attendance-treasurer@example.com'],
    ['secretary', 'attendance-secretary@example.com'],
  ]) {
    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'rehearsal-password' }),
    });
    const body = await login.json();
    assert.equal(login.status, 200, `the rehearsal ${who} could not sign in`);
    tokens[who] = body.token;
  }
});

test.after(async () => {
  if (skip) return;
  server?.close();
  await mongoose.connection.dropDatabase().catch(() => {});
  await mongoose.disconnect();
});

// The page's text with its line breaks flattened, so a sentence that pdfkit split into two runs can
// be asserted as the sentence it reads as.
const flat = (text) => text.replace(/\s+/g, ' ');

test('the register is the roll only, with the ID and phone the door checks', { skip }, async () => {
  const { status, res, buffer, text } = await printRegister('treasurer');
  assert.equal(status, 200);
  assert.match(res.headers.get('content-type'), /application\/pdf/);
  assert.match(res.headers.get('content-disposition'), /attendance-register\.pdf/);
  assert.equal(buffer.subarray(0, 5).toString('latin1'), '%PDF-', 'a real PDF, not an error page');
  assert.match(buffer.toString('latin1'), /%%EOF/, 'and a finished one');

  const page = flat(text);
  for (const wanted of [
    'Wanjiru Mwangi',
    'Peter Otieno',
    'No Id Yet',
    'Achieng Foot',
    '24681357',
    '13572468',
    '0722000111',
    '0733000222',
    'Signature',
  ]) {
    assert.ok(page.includes(wanted), `"${wanted}" is missing from the register the office prints`);
  }
  // A member who has left is not expected at the meeting, so he is not on the register to be signed.
  assert.ok(!page.includes('Left Last Year'), 'the resigned member must be filtered out of the query');
  // Nor is a member the office took off the roll: he is still on the books and still paying, he is
  // simply not a line the pen signs.
  assert.ok(!page.includes('Off The Roll'), 'a member off the roll must not be printed');
  assert.ok(page.includes('4 members on the roll'), 'the register counts the lines there are to sign');
  // Down the alphabet, the way the office reads its own book — and then the line it signs off under,
  // which is last even though "Achieng" files first. That flag has to survive the query too: it is
  // selected for exactly this reason.
  const order = ['No Id Yet', 'Peter Otieno', 'Wanjiru Mwangi', 'Achieng Foot'].map((n) => page.indexOf(n));
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    'N, P, W — then the foot of the register, whatever his surname'
  );
});

test('the meeting date can be given, and the group’s week is printed beside it', { skip }, async () => {
  const { status, text } = await printRegister('treasurer', '?date=2026-10-17');
  assert.equal(status, 200);
  const page = flat(text);
  assert.ok(page.includes('Meeting date: 17 Oct 2026'), 'the day the office asked for');
  assert.match(page, /Week no\.: \d+/, 'and the cycle week that day falls in');
});

test('a date that is not a day is refused, not printed onto the register', { skip }, async () => {
  const wrongShape = await printRegister('treasurer', '?date=17-10-2026');
  assert.equal(wrongShape.status, 400);
  assert.match(wrongShape.json().message, /YYYY-MM-DD/);

  // 31 April reads as a date and is not one: JavaScript would roll it forward to 1 May and the
  // register would say a meeting was held on a day the office did not choose.
  const impossible = await printRegister('treasurer', '?date=2026-04-31');
  assert.equal(impossible.status, 400, 'an impossible day is refused, never rolled forward');
  assert.match(impossible.json().message, /real day/);
});

test('only the roles that keep the register can print the meeting register', { skip }, async () => {
  // It carries ID numbers, which are the key to a member's own record, so the secretary — who
  // reads the register but does not keep it — is refused by the API rather than by his menu.
  const refused = await printRegister('secretary');
  assert.equal(refused.status, 403);

  const anonymous = await printRegister('nobody');
  assert.equal(anonymous.status, 401);
});
