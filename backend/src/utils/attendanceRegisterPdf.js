const PDFDocument = require('pdfkit');
const { CHAMA_NAME } = require('../data/branding');
const { toEatDateString } = require('./weekCycle');
const { drawLetterhead } = require('./pdfBrand');

// The attendance register: the page the office carries to a meeting and signs as each member
// arrives, so the minute can say who was in the room.
//
// It is deliberately a *different page* from the register the office exports (routes/members,
// /export), not a filter of it. That export is the workbook: everyone on the books, what each has
// paid, where each stands, and the members who have left. This page answers one question at a
// door: "is this the person in front of me?" — and gives the pen a line to sign on. Only the four
// things that answer it, and nothing else:
//
//     No.   Name        ID no.        Phone        Signature ______________
//
// Active members only, and only those on the roll (Member.attendanceRoll). A member who has
// resigned is not expected at the meeting, so he is not on the register and cannot be signed in by
// mistake; nor is a member the office has taken off the roll without him leaving — the client's
// roll ends where it ends. The workbook still accounts for both.
//
// Down the alphabet, because that is how the office's own paper register is read, and how the
// register this page replaced was set: a member looks for his line where he has always found it.
// Then the lines the office has put at the foot (Member.attendanceRollLast), because the client's
// register signs off under one man's name and the printed page has to end there too.
//
// It carries the ID number, which the member register does not, because the register the client
// holds is checked at the door against the ID on the member's card. That makes this the most
// sensitive page the system prints: an ID is the key to a member's own passbook. So it is gated to
// the same three roles as the rest of the register (super_admin, admin, treasurer — see
// routes/memberRoutes), it is the *only* thing on the page besides a name and the office's own
// phone number, and its own letterhead says what it is, so a copy left on a table is recognisable
// for what it is rather than looking like a harmless list of names.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// 'YYYY-MM-DD' (the group's own calendar day) as '17 Apr 2026'. A blank date prints as a ruled
// gap instead, so a register printed for a meeting whose day is not known yet can be filled by hand.
function dayLabel(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!match) return '____________';
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

const MARGIN = 40;
const GAP = 8;
const RULE = '#ccc';
const STRIPE = '#f4f6f9';
const CELL_PAD = 5;
// A row is at least this tall: one line of type plus the room a hand needs to sign on the line
// without catching the row above it.
const ROW_MIN = 22;
// The line a member signs on, inset from the edges of its column so two signatures never meet.
const SIGN_INSET = 4;

// A4 portrait: 595 wide, so 515 inside the margins. The five widths plus their four gaps come to
// 508, which leaves a little slack rather than a table that runs off the page.
const COLUMNS = [
  { key: 'no', label: 'No.', width: 24, align: 'right' },
  { key: 'name', label: 'Name', width: 174 },
  { key: 'nationalId', label: 'ID no.', width: 88 },
  { key: 'phone', label: 'Phone', width: 80 },
  // Where the member signs. Wide enough for a signature as it is actually written, not for a tick.
  { key: 'sign', label: 'Signature', width: 110 },
];
let cursor = MARGIN;
for (const col of COLUMNS) {
  col.x = cursor;
  cursor += col.width + GAP;
}
const TABLE_WIDTH = cursor - GAP - MARGIN;

// The rows the register prints, from the members a caller has read.
//
// Active members only, and on the roll — that is the whole point of the page — down the alphabet,
// then whatever the office has put at the foot. Kept here rather than in the controller so the rule
// can be read and tested on its own, and so a second caller cannot print a register that quietly
// includes a member who has left or one the office has taken off the roll.
//
// Names are compared as words, not as bytes: "Ndungu" files under N wherever it is spelled, and a
// name that differs only in case does not jump to the top. Two members of the same name keep their
// register order, so the page is stable from one print to the next.
//
// The foot of the page is Member.attendanceRollLast — the client's own register ends with one
// member's name, so that line has to be the last on the page rather than wherever the alphabet puts
// it. Anyone not marked prints in the alphabet as usual, and several marked lines keep name order
// among themselves.
function byName(a, b) {
  const left = String(a.name || '').localeCompare(String(b.name || ''), 'en');
  if (left !== 0) return left;
  return String(a.regNumber || '').localeCompare(String(b.regNumber || ''), 'en');
}

function attendanceRows(members) {
  const onRoll = (members || []).filter((m) => m && m.active !== false && m.attendanceRoll !== false);
  const alphabet = onRoll.filter((m) => m.attendanceRollLast !== true).sort(byName);
  const atTheFoot = onRoll.filter((m) => m.attendanceRollLast === true).sort(byName);

  return [...alphabet, ...atTheFoot].map((m) => ({
    name: m.name || '',
    // An ID is free text on purpose: it may be a blank, or a note like "not yet issued". Both
    // print as they are stored — the note is useful at the door, a blank is a member the office
    // has to chase, and hiding either would make the register look complete when it is not.
    nationalId: m.nationalId || '',
    phone: m.phone || '',
  }));
}

function cellText(row, key, index) {
  if (key === 'no') return String(index + 1);
  // The signature column is a ruled line, not a string: see the drawing loop below.
  if (key === 'sign') return '';
  return row[key] || '—';
}

function tableHeader(doc, y) {
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#444');
  for (const col of COLUMNS) {
    doc.text(col.label, col.x, y, { width: col.width, align: col.align || 'left', lineBreak: false });
  }
  doc.moveTo(MARGIN, y + 14).lineTo(MARGIN + TABLE_WIDTH, y + 14).strokeColor(RULE).stroke();
  doc.font('Helvetica').fillColor('#000');
  return y + 20;
}

function ensureRoom(doc, y, needed) {
  if (y + needed <= doc.page.height - doc.page.margins.bottom) return y;
  doc.addPage();
  return tableHeader(doc, MARGIN);
}

// Where the three offices sign the register off. A register that cannot be signed is a list of
// names, not a record of a meeting, so the three offices that answer for one get a line each — and
// the day's count, which is the figure the minute quotes.
function signatureBlock(doc, y, count) {
  // Signed off under the last name if there is room for two short lines; on a page of its own if
  // not. Kept to about fifty points, so a full register rarely needs that second page at all.
  if (y + 58 > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
    y = MARGIN;
  } else {
    y += 12;
  }
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#444')
    .text(`Members present: ________ of ${count}`, MARGIN, y, { width: TABLE_WIDTH, lineBreak: false });

  const rule = y + 24;
  const colW = TABLE_WIDTH / 3;
  doc.font('Helvetica').fontSize(8).fillColor('#888');
  ['Secretary', 'Chairperson', 'Treasurer'].forEach((label, i) => {
    const x = MARGIN + i * colW;
    doc.save().moveTo(x, rule).lineTo(x + colW - 30, rule).lineWidth(0.8).strokeColor('#999').stroke().restore();
    doc.text(label, x, rule + 3, { width: colW - 30, lineBreak: false });
  });
  doc.fillColor('#000');
  return rule + 18;
}

// Streams the attendance register as a PDF. `compress: false` is for the tests, which read the
// page's own text back out of the content stream.
//
// `rows` is what attendanceRows() returned ({ name, nationalId, phone }), `meetingDate` the day the
// meeting is held on as 'YYYY-MM-DD' (the group's calendar day), and `weekNumber` the group cycle's
// week for that day — omitted when a caller has no cycle to hand, in which case the line simply
// does not mention a week.
function renderAttendanceRegisterPdf(
  res,
  { rows, chamaName, preparedBy = '', meetingDate = '', weekNumber = null, generatedAt = new Date() },
  { compress = true } = {}
) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="attendance-register.pdf"');

  const name = chamaName || CHAMA_NAME;
  // Buffered, so every page can be numbered once the last one is known.
  const doc = new PDFDocument({
    margin: MARGIN,
    size: 'A4',
    layout: 'portrait',
    bufferPages: true,
    compress,
  });
  doc.pipe(res);

  const count = rows.length;
  const week = Number.isFinite(weekNumber) ? `  ·  Week ${weekNumber}` : '';
  const prepared = `Prepared ${dayLabel(toEatDateString(generatedAt))}${preparedBy ? ` by ${preparedBy}` : ''}`;

  drawLetterhead(doc, {
    name,
    title: 'Attendance register',
    // Says on the paper itself what it is: a register that carries ID numbers, for the office.
    // The count is the members on the roll, not the members on the books: the two differ when the
    // office has taken someone off the roll, and the figure a signature line goes under has to be
    // the number of lines above it.
    detail:
      `${count} member${count === 1 ? '' : 's'} on the roll${week}  ·  ${prepared}  ·  ` +
      'Office copy - contains ID numbers',
  });

  // The meeting, written in before the first name so the register says which meeting it belongs to.
  // One line for the three of them, so the y is taken once — each doc.text would otherwise move
  // the cursor down a line and the venue would print below the date instead of beside it.
  const metaY = doc.y;
  doc.font('Helvetica').fontSize(9).fillColor('#444');
  doc.text(`Meeting date: ${dayLabel(meetingDate)}`, MARGIN, metaY, { width: 210, lineBreak: false });
  if (Number.isFinite(weekNumber)) {
    doc.text(`Week no.: ${weekNumber}`, MARGIN + 220, metaY, { width: 110, lineBreak: false });
  }
  doc.text('Venue: ____________________', MARGIN + 340, metaY, { width: TABLE_WIDTH - 340, lineBreak: false });
  doc.fillColor('#000');
  doc.y = metaY + 26;

  let y = tableHeader(doc, doc.y);

  if (count === 0) {
    doc.font('Helvetica').fontSize(9).fillColor('#666').text('No members on the roll yet.', MARGIN, y);
    doc.fillColor('#000');
  }

  rows.forEach((row, index) => {
    doc.font('Helvetica').fontSize(9.5);
    const cells = COLUMNS.map((col) => cellText(row, col.key, index));
    // A long name, or an ID holding a note ("not yet issued"), wraps rather than running into the
    // next column, so the row is as tall as its tallest cell. Measured before drawing, because the
    // stripe goes down first.
    const height = Math.max(
      ROW_MIN,
      ...COLUMNS.map((col, i) => doc.heightOfString(cells[i], { width: col.width }) + CELL_PAD * 2)
    );
    y = ensureRoom(doc, y, height);

    if (index % 2 === 1) {
      doc.rect(MARGIN - 3, y - 1, TABLE_WIDTH + 6, height).fill(STRIPE);
    }
    doc.fillColor('#000');
    COLUMNS.forEach((col, i) => {
      if (col.key === 'sign') return;
      doc.text(cells[i], col.x, y + CELL_PAD, { width: col.width, align: col.align || 'left' });
    });

    // The line to sign on: ruled across the column, near the bottom of the row so the pen has the
    // whole band above it and never crosses the line into the row below. Drawn dark enough to
    // survive a photocopy, which is how the office keeps it.
    const sign = COLUMNS.find((c) => c.key === 'sign');
    doc
      .save()
      .moveTo(sign.x + SIGN_INSET, y + height - 5)
      .lineTo(sign.x + sign.width - SIGN_INSET, y + height - 5)
      .lineWidth(0.8)
      .strokeColor('#555')
      .stroke()
      .restore();

    y += height;
  });

  if (count > 0) {
    // A hairline under the last row, so the table reads as closed before the signatures start.
    doc.moveTo(MARGIN, y).lineTo(MARGIN + TABLE_WIDTH, y).strokeColor(RULE).stroke();
    signatureBlock(doc, y, count);
  }

  // The footer, on every page: which page of how many, so a loose page can be put back in order.
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    // Written inside the bottom margin, which pdfkit would otherwise answer with a new page.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#888')
      .text(`${name}  ·  Attendance register  ·  Page ${i + 1} of ${range.count}`, MARGIN, doc.page.height - 34, {
        width: TABLE_WIDTH,
        align: 'center',
        lineBreak: false,
      });
    doc.page.margins.bottom = bottom;
  }

  doc.end();
}

module.exports = { attendanceRows, renderAttendanceRegisterPdf };
