// The attendance register as a printed page (utils/attendanceRegisterPdf).
//
// The register the office carries to a meeting and signs off. Four things decide whether it is fit
// for that: only the members who are expected are on it — active, and on the roll — the rows come
// down the alphabet the office reads its own book in and end with the line the office signs off
// under, each row has the ID the door checks against the card, and a ruled line to sign on. A
// register that also carried money, email addresses or the members who have left would be a
// different document — the workbook the office exports (/export) — so what it leaves out is
// asserted as carefully as what it carries.
const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');

const { attendanceRows, renderAttendanceRegisterPdf } = require('../src/utils/attendanceRegisterPdf');

const member = (n, over = {}) => ({
  name: `Member ${n}`,
  nationalId: `1234${String(n).padStart(4, '0')}`,
  phone: `0712${String(100000 + n)}`,
  // The books keep a register number for every member; the register no longer orders by it, but a
  // member with none is still a member and has to print.
  regNumber: `CM-${String(n).padStart(4, '0')}`,
  active: true,
  ...over,
});

// A real writable stream, because PDFKit pipes into it. Uncompressed, so the page's own text can
// be read back: PDFKit writes each run of text as a hex string inside a TJ array.
async function render(rows, extra = {}) {
  const headers = {};
  const sink = new PassThrough();
  sink.setHeader = (name, value) => {
    headers[name] = value;
  };
  const chunks = [];
  sink.on('data', (chunk) => chunks.push(chunk));

  renderAttendanceRegisterPdf(
    sink,
    {
      rows,
      chamaName: 'Example Chama',
      preparedBy: 'Victor',
      meetingDate: '2026-10-17',
      weekNumber: 117,
      generatedAt: new Date('2026-10-17T09:00:00Z'),
      ...extra,
    },
    { compress: false }
  );
  await new Promise((resolve) => sink.on('end', resolve));

  const pdf = Buffer.concat(chunks).toString('latin1');
  const text = [...pdf.matchAll(/<([0-9a-f]+)>/g)]
    .map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1'))
    .join('');
  return { headers, pdf, text, pages: (pdf.match(/\/Type \/Page\b/g) || []).length };
}

test('the register is written as a finished PDF that names the group and what it is', async () => {
  const { headers, pdf, text } = await render([member(1), member(2)]);

  assert.equal(headers['Content-Type'], 'application/pdf');
  assert.match(headers['Content-Disposition'], /attendance-register\.pdf/);
  assert.match(pdf, /^%PDF-/, 'a real PDF, not an empty stream');
  assert.match(pdf, /%%EOF/, 'and a finished one, not a truncated file');
  // A4 portrait, because the register is a column of names to sign, not a table of figures.
  assert.match(pdf, /\/MediaBox \[0 0 595\.28 841\.89\]/, 'portrait, the register a meeting is signed on');
  assert.ok(text.includes('Example Chama'));
  assert.ok(text.includes('Attendance register'));
  // The paper says what it is, so a copy left on a table is recognisable for what it holds.
  assert.ok(text.includes('Office copy - contains ID numbers'));
});

test('only the members who are expected at the meeting are on the register', () => {
  const rows = attendanceRows([
    member(1, { name: 'Still Here' }),
    member(2, { name: 'Left Last Year', active: false }),
    member(3, { name: 'Also Here' }),
  ]);

  assert.deepEqual(
    rows.map((r) => r.name),
    ['Also Here', 'Still Here'],
    'the resigned member is off the register, and the rest keep their numbers'
  );
});

test('a member taken off the roll is not printed, though he is still a member', () => {
  // The client's roll ends where it ends, and a name can be struck off it without the man having
  // resigned. Nothing about him changes — only whether there is a line for the pen to sign.
  const rows = attendanceRows([
    member(1, { name: 'On The Roll' }),
    member(2, { name: 'Off The Roll', attendanceRoll: false }),
    member(3, { name: 'Never Says', attendanceRoll: undefined }),
  ]);

  assert.deepEqual(
    rows.map((r) => r.name),
    ['Never Says', 'On The Roll'],
    'off the roll is off the register; a member with no flag at all is still on it'
  );
});

test('the register is read down the alphabet, as the office reads its own book', () => {
  // A name is looked for where the surname files it, whatever its register number: the register this
  // page replaced was set that way, and a member who has always found his line under N must not
  // have to hunt for it because his number is low.
  const rows = attendanceRows([
    member(3, { name: 'Zabron Macharia' }),
    member(1, { name: 'wilson kabichu' }),
    { name: 'Benard Ngugi', nationalId: '', phone: '', active: true },
    member(2, { name: 'Ndungu Mbugua' }),
  ]);

  assert.deepEqual(rows.map((r) => r.name), [
    'Benard Ngugi',
    'Ndungu Mbugua',
    'wilson kabichu',
    'Zabron Macharia',
  ]);
});

test('the line the office signs off under is printed last, after the alphabet', () => {
  // The group's own register ends with one member's name, so the register has to end there too. It is
  // a flag on the member (attendanceRollLast), not a name written into the printer: the office can
  // move it, or clear it, without a code change.
  const rows = attendanceRows([
    member(1, { name: 'Aaron First', attendanceRollLast: true }),
    member(2, { name: 'Zabron Macharia' }),
    member(3, { name: 'Benard Ngugi' }),
  ]);

  assert.deepEqual(
    rows.map((r) => r.name),
    ['Benard Ngugi', 'Zabron Macharia', 'Aaron First'],
    'the foot of the register is last, even where the alphabet would have put him first'
  );
});

test('several lines at the foot keep name order among themselves, and the count includes them', async () => {
  const rows = attendanceRows([
    member(4, { name: 'Second Foot', attendanceRollLast: true }),
    member(1, { name: 'Aaron First', attendanceRollLast: true }),
    member(2, { name: 'Benard Ngugi' }),
  ]);
  assert.deepEqual(rows.map((r) => r.name), ['Benard Ngugi', 'Aaron First', 'Second Foot']);

  const { text } = await render(rows);
  assert.ok(text.includes('3 members on the roll'), 'a line at the foot is still a line to sign');
  assert.ok(text.includes('Members present: ________ of 3'));
});

test('a member who has left is not printed, so he cannot be signed by mistake', async () => {
  const { text } = await render(
    attendanceRows([member(1, { name: 'Still Here' }), member(2, { name: 'Left Last Year', active: false })])
  );
  assert.ok(text.includes('Still Here'));
  assert.ok(!text.includes('Left Last Year'), 'a resigned member must not be on the meeting register');
  assert.ok(text.includes('1 member on the roll'), 'and the count says how many lines there are to sign');
});

test('each row carries the number, the name, the ID and the phone', async () => {
  const { text } = await render(
    attendanceRows([
      member(1, { name: 'Wanjiru Mwangi', nationalId: '24681357', phone: '0722000111' }),
      member(2, { name: 'Peter Otieno', nationalId: '13572468', phone: '0733000222' }),
    ])
  );

  for (const wanted of [
    'No.',
    'Name',
    'ID no.',
    'Phone',
    'Signature',
    'Wanjiru Mwangi',
    'Peter Otieno',
    '24681357',
    '0722000111',
    '13572468',
    '0733000222',
  ]) {
    assert.ok(text.includes(wanted), `"${wanted}" is missing from the attendance register`);
  }
  // The date and the group's week, so the register says which meeting it belongs to.
  assert.ok(text.includes('Meeting date: 17 Oct 2026'));
  assert.ok(text.includes('Week no.: 117'));
  assert.ok(text.includes('Prepared 17 Oct 2026 by Victor'));
});

test('a member with no ID still gets a row, with the note the office typed', async () => {
  // An ID may be blank, or a note like "not yet issued". Hiding either would make the register look
  // complete when the office still has a member to chase.
  const rows = attendanceRows([
    member(1, { name: 'No Id Yet', nationalId: '' }),
    member(2, { name: 'Noted', nationalId: 'not yet issued' }),
  ]);
  assert.equal(rows[0].nationalId, '');

  const { text } = await render(rows);
  assert.ok(text.includes('No Id Yet'));
  assert.ok(text.includes('not yet issued'));
});

test('the register is signed off, with the day’s count', async () => {
  const { text } = await render(
    attendanceRows([member(1), member(2), member(3, { name: 'Third', active: false })])
  );
  assert.ok(text.includes('Members present: ________ of 2'));
  for (const office of ['Secretary', 'Chairperson', 'Treasurer']) {
    assert.ok(text.includes(office), `the ${office} needs a line to sign on`);
  }
});

test('a roster too long for one page continues on the next with the headings again', async () => {
  const { pages, text } = await render(attendanceRows(Array.from({ length: 60 }, (_, i) => member(i + 1))));

  assert.ok(pages >= 2, `60 members should not fit on one portrait page, got ${pages}`);
  assert.ok(text.includes('Member 60'), 'the last member must reach the register');
  // The heading row is drawn once per page that carries rows. A last page holding nothing but the
  // signatures is the one page allowed not to have one.
  const headings = text.split('Signature').length - 1;
  assert.ok(
    headings === pages || headings === pages - 1,
    `each page of rows repeats the column headings (${headings} headings over ${pages} pages)`
  );
  assert.ok(headings >= 2, 'a second page must be labelled too');
  assert.ok(text.includes(`Page ${pages} of ${pages}`), 'pages are numbered out of the total');
});

test('an empty register still prints, and says why there is nobody on it', async () => {
  const { pdf, text } = await render([]);
  assert.match(pdf, /%%EOF/);
  assert.ok(text.includes('0 members on the roll'));
  assert.ok(text.includes('No members on the roll yet.'));
  assert.ok(!text.includes('Members present:'), 'nothing to sign off over an empty register');
});

test('names the printer font cannot draw print as their plain letters', async () => {
  // The standard PDF fonts stop at Latin-1; Gikuyu names are written with ĩ and ũ. The letterhead
  // makes every string safe, so a name reaches the paper as Gikuyu, not as "G?k?y?".
  const { text } = await render(attendanceRows([member(1, { name: 'Wanjiru Gĩkũyũ' })]));
  assert.ok(text.includes('Wanjiru Gikuyu'));
  assert.ok(!text.includes('G?k?y?'));
});
