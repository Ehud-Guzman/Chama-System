// The number on a receipt, without a database.
//
// What matters is the shape: five digits, a stable prefix, and the same number for the same value
// however many times it is asked for. The counter itself (models/Counter) is atomic and is exercised
// against a real database by test/integration/paymentDocuments.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');

const { formatReceiptNo, RECEIPT_PREFIX } = require('../src/utils/receiptNumber');

test('a receipt number is the prefix and five digits', () => {
  assert.equal(RECEIPT_PREFIX, 'R');
  assert.equal(formatReceiptNo(1), 'R-00001');
  assert.equal(formatReceiptNo(12), 'R-00012');
  assert.equal(formatReceiptNo(99999), 'R-99999');
});

test('the number is padded, not cut, once it runs past five digits', () => {
  // A group does not take a hundred thousand payments a year, but a number that was silently cut
  // short would collide with an earlier one, and padStart does the right thing either way.
  assert.equal(formatReceiptNo(100000), 'R-100000');
  assert.equal(formatReceiptNo('7'), 'R-00007');
});
