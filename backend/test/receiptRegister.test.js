// The register of issued receipts, without a database.
//
// What is checked here is what the office would notice if it were wrong: a file named after something
// other than the number on the paper, a row carrying the PDF, a search that finds the wrong members
// because a number was treated as a regular expression, and a receipt redrawn from the payment rather
// than from the figures it was issued with.
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  receiptFileName,
  receiptSummary,
  receiptDocument,
  issuedReceiptFilter,
} = require('../src/utils/receiptRegister');

const row = {
  _id: 'abc',
  receiptNo: 'R-00012',
  member: 'member-1',
  memberName: 'Mary Wanjiru',
  regNumber: 'E/1',
  contribution: 'contribution-1',
  typeName: 'Weekly contribution',
  amount: 1400,
  grossAmount: 1800,
  fineDeducted: 400,
  method: 'mobile',
  note: 'QGR4XYZ123',
  paidAt: new Date('2026-04-12T09:00:00.000Z'),
  createdAt: new Date('2026-04-12T09:05:00.000Z'),
  issuedByName: 'Treasurer',
};

test('the file is named after the number on the paper', () => {
  assert.equal(receiptFileName(row), 'receipt-R-00012.pdf');
  // A row filed by hand without a number still gets a name rather than an empty one.
  assert.equal(receiptFileName({ contribution: 'contribution-1' }), 'receipt-contribution-1.pdf');
  assert.equal(receiptFileName(null), 'receipt-receipt.pdf');
});

test('a row of the register carries what the screen shows, and not the page itself', () => {
  const summary = receiptSummary(row);
  assert.equal(summary.id, 'abc');
  assert.equal(summary.receiptNo, 'R-00012');
  assert.equal(summary.memberId, 'member-1');
  assert.equal(summary.contributionId, 'contribution-1');
  assert.equal(summary.amount, 1400);
  assert.equal(summary.grossAmount, 1800);
  assert.equal(summary.fineDeducted, 400);
  assert.equal(summary.fileName, 'receipt-R-00012.pdf');
  assert.equal(summary.downloadUrl, '/api/reports/receipts/abc/pdf');
});

test('the page is drawn from the register row, not from the payment it came from', () => {
  // The two figures the statement prints against a payment, and the member's name as it stood at the
  // time: a correction to the contribution afterwards must not rewrite a receipt he is holding.
  const figures = receiptDocument(row);
  assert.equal(figures.receiptNo, 'R-00012');
  assert.equal(figures.memberName, 'Mary Wanjiru');
  assert.equal(figures.amount, 1400);
  assert.equal(figures.grossAmount, 1800);
  assert.equal(figures.fineDeducted, 400);
  assert.equal(figures.method, 'mobile');
  assert.equal(figures.note, 'QGR4XYZ123');
  assert.equal(figures.paidAt, row.paidAt);
  assert.equal(figures.issuedByName, 'Treasurer');
  // Nothing here is read off the payment: the row is the snapshot.
  assert.equal('data' in figures, false);
});

test('the search is text, not a pattern: a number with a dash finds only itself', () => {
  const filter = issuedReceiptFilter({ q: 'R-00012' });
  const byNumber = filter.$or[0].receiptNo;
  assert.equal(byNumber.test('R-00012'), true);
  assert.equal(byNumber.test('R00012'), false);

  // A member called "A. Ochieng": the dot matches a character, not "any character".
  const dotted = issuedReceiptFilter({ q: 'A. Ochieng' }).$or[1].memberName;
  assert.equal(dotted.test('A. Ochieng'), true);
  assert.equal(dotted.test('Ax Ochieng'), false);

  // The name, the register number and the fund are searched too, so one box answers every question.
  assert.equal(issuedReceiptFilter({ q: 'E/1' }).$or[2].regNumber.test('E/1'), true);
  assert.equal(issuedReceiptFilter({ q: 'weekly' }).$or[3].typeName.test('Weekly contribution'), true);
});

test('one member’s receipts are filtered by the member, and a blank search filters nothing', () => {
  assert.deepEqual(issuedReceiptFilter({ memberId: 'm1' }), { member: 'm1' });
  assert.deepEqual(issuedReceiptFilter({ q: '   ' }), {});
  assert.deepEqual(issuedReceiptFilter(), {});
});

test('a row with no member or id still answers without crashing', () => {
  const summary = receiptSummary({ receiptNo: 'R-00001' });
  assert.equal(summary.memberId, null);
  assert.equal(summary.contributionId, null);
  assert.equal(summary.amount, 0);
  assert.equal(receiptSummary(null), null);
  assert.equal(receiptDocument(null), null);
});
