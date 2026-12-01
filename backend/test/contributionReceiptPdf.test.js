// A payment's receipt as a page (utils/contributionReceiptPdf).
//
// This is the paper a member walks away with, so what is checked here is what he would check: his own
// name, the number on the top right, what he paid, how, and when. Drawn uncompressed so the page's
// own text can be read back — PDFKit writes each run of text as a hex string inside a TJ array.
const test = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');

// The pages below are read back as text, and an embedded font stores glyph numbers rather than
// characters (utils/pdfFonts). The standard fonts are what a test wants here — the same switch
// meetingReport.test.js uses.
process.env.PDF_FONTS = 'standard';

const { renderContributionReceiptPdf, methodLabel } = require('../src/utils/contributionReceiptPdf');

const receipt = (over = {}) => ({
  receiptNo: 'R-00012',
  memberName: 'Wanjiru Gikuyu',
  regNumber: 'E/1',
  typeName: 'Weekly contribution',
  amount: 1400,
  grossAmount: null,
  fineDeducted: 0,
  method: 'mobile',
  note: '',
  paidAt: new Date('2026-04-12T09:00:00.000Z'),
  issuedByName: 'Treasurer',
  ...over,
});

async function render(over = {}) {
  const headers = {};
  const sink = new PassThrough();
  sink.setHeader = (name, value) => {
    headers[name] = value;
  };
  const chunks = [];
  sink.on('data', (chunk) => chunks.push(chunk));

  renderContributionReceiptPdf(sink, receipt(over), 'Example Chama', { compress: false });
  await new Promise((resolve) => sink.on('end', resolve));

  const pdf = Buffer.concat(chunks).toString('latin1');
  const text = [...pdf.matchAll(/<([0-9a-f]+)>/g)]
    .map(([, hex]) => Buffer.from(hex, 'hex').toString('latin1'))
    .join(' ');
  // PDFKit breaks a run wherever the font's kerning pairs say so — "W eekly contr ib ution" is one
  // word on the page. The letters are what matter here, so the assertions read the page squashed.
  const flat = text.replace(/\s+/g, '');
  return { headers, pdf, text, flat, pages: (pdf.match(/\/Type \/Page\b/g) || []).length };
}

test('the receipt is a finished one-page PDF named after its number', async () => {
  const { headers, pdf, pages } = await render();

  assert.equal(headers['Content-Type'], 'application/pdf');
  assert.equal(headers['Content-Disposition'], 'attachment; filename="receipt-R-00012.pdf"');
  assert.match(pdf, /^%PDF-/, 'a real PDF, not an empty stream');
  assert.match(pdf, /%%EOF/, 'and a finished one, not a truncated file');
  assert.equal(pages, 1, 'a receipt is one page: it answers one question');
});

test('the page carries the number, the member, the fund and the amount', async () => {
  const { flat } = await render();

  for (const wanted of [
    'ExampleChama',
    'Receipt',
    'RECEIPTNO.',
    'R-00012',
    'WanjiruGikuyu',
    'Membernumber',
    'E/1',
    'Weeklycontribution',
    'Ksh1,400',
    'M-Pesa/mobilemoney',
    '12Apr2026',
    'Treasurer',
    // It says what it is for, in words, so a page found loose in a drawer still means something.
    'Receivedwiththanks',
  ]) {
    assert.ok(flat.includes(wanted.replace(/\s+/g, '')), `"${wanted}" is missing from the receipt`);
  }
});

test('the receipt says it is not a statement, in as many words', async () => {
  // The distinction matters: a receipt proves money came in, a statement says what is held. A member
  // waving a receipt at a meeting must not be able to be told it is his statement.
  const { flat } = await render();
  assert.ok(flat.includes('Itisnotastatementofwhatisheldforhim'));
  assert.ok(flat.includes("member'sstatement"));
});

test('a payment that cleared a fine says so, with both figures', async () => {
  const { flat } = await render({ amount: 1400, grossAmount: 1800, fineDeducted: 400 });
  assert.ok(flat.includes('Ksh1,800'), 'what he handed over');
  assert.ok(flat.includes('Ksh400'), 'what went to fines');
  assert.ok(flat.includes('OftheKsh1,800handedover'));
  assert.ok(flat.includes('appliedtofines'));
});

test('an ordinary payment carries no fine line at all', async () => {
  const { flat } = await render();
  assert.ok(!flat.includes('appliedtofines'));
});

test('the M-Pesa line a payment came with is printed with it, and left off when there is none', async () => {
  const withNote = await render({ note: 'QGR4XYZ123 Confirmed. Ksh1,400.00 sent to CHAMA' });
  assert.ok(withNote.flat.includes('Paymentreference'));
  assert.ok(withNote.flat.includes('QGR4XYZ123'));

  const withoutNote = await render();
  assert.ok(!withoutNote.flat.includes('Paymentreference'));
});

test('a method the app does not know is printed as it was stored, not guessed at', () => {
  assert.equal(methodLabel('cash'), 'Cash');
  assert.equal(methodLabel('bank'), 'Bank');
  assert.equal(methodLabel('mobile'), 'M-Pesa / mobile money');
  assert.equal(methodLabel('other'), 'Other');
  assert.equal(methodLabel('cheque'), 'cheque');
  assert.equal(methodLabel(''), '—');
  assert.equal(methodLabel(undefined), '—');
});
