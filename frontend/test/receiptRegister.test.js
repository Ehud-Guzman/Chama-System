// What the Receipts tab says about each receipt, and what the screen says right after a payment
// issues one.
//
// These are the words the office relies on: a receipt described with the wrong fund or the wrong day
// sends somebody looking for a paper that does not exist, and "emailed" standing in for a send that
// failed is the kind of claim that gets repeated to a member.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  receiptLine,
  matchesReceipt,
  searchReceipts,
  receiptHeading,
  statementDelivery,
} from '../src/utils/receiptRegister.js';

const receipt = {
  id: '1',
  receiptNo: 'R-00012',
  memberName: 'Mary Wanjiru',
  regNumber: 'E/1',
  typeName: 'Weekly contribution',
  amount: 1400,
  method: 'mobile',
  paidAt: '2026-04-12T09:00:00.000Z',
  issuedByName: 'Treasurer',
};

test('a receipt is described by its number, its fund, its amount and its day', () => {
  assert.equal(receiptLine(receipt), 'R-00012 · Weekly contribution · Ksh 1,400 · 12 Apr 2026');
  // A row missing its pieces still reads as a sentence rather than as ", , ,".
  assert.equal(receiptLine({ receiptNo: 'R-00013' }), 'R-00013 · Contribution');
  assert.equal(receiptLine(null), 'No number · Contribution');
});

test('the search is text, and finds a receipt by number, member, fund or reference', () => {
  assert.equal(matchesReceipt(receipt, 'R-00012'), true);
  assert.equal(matchesReceipt(receipt, 'r-0001'), true, 'a number is not case-sensitive here');
  assert.equal(matchesReceipt(receipt, 'wanjiru'), true);
  assert.equal(matchesReceipt(receipt, 'E/1'), true);
  assert.equal(matchesReceipt(receipt, 'weekly'), true);
  assert.equal(matchesReceipt({ ...receipt, note: 'QGR4XYZ123 Confirmed' }, 'qgr4xyz'), true);
  assert.equal(matchesReceipt(receipt, 'otieno'), false);
  // A blank search is not a filter: it shows everything.
  assert.equal(matchesReceipt(receipt, '   '), true);
  assert.deepEqual(searchReceipts([receipt], 'mary').map((row) => row.id), ['1']);
  assert.deepEqual(searchReceipts([receipt], 'nobody'), []);
});

test('the heading says how many receipts this is, and whether more are behind it', () => {
  assert.equal(receiptHeading({ shown: 1, total: 1 }), '1 receipt');
  assert.equal(receiptHeading({ shown: 3, total: 3 }), '3 receipts');
  assert.equal(receiptHeading({ shown: 100, total: 340 }), 'The newest 100 of 340 receipts');
  assert.equal(receiptHeading(), '0 receipts');
});

test('the delivery line tells the four outcomes apart, and never guesses', () => {
  const sending = statementDelivery({ status: 'sending', to: 'mary@example.com' });
  assert.equal(sending.label, 'Statement being emailed to mary@example.com');
  assert.equal(sending.tone, 'muted');

  const sent = statementDelivery({ status: 'sent', to: 'mary@example.com' });
  assert.equal(sent.label, 'Statement emailed to mary@example.com');
  assert.equal(sent.tone, 'ok');

  const failed = statementDelivery({ status: 'failed', to: 'mary@example.com', error: '535: auth failed' });
  assert.match(failed.label, /could not be emailed: 535: auth failed/);
  assert.match(failed.label, /filed in Reports/);
  assert.equal(failed.tone, 'alert');

  // Nobody was asked, and the reason is the thing the office acts on.
  const noAddress = statementDelivery({ status: 'not_sent', error: 'There is no usable email address on Nick’s record.' });
  assert.match(noAddress.label, /^Statement filed, not emailed — There is no usable email address/);
  assert.equal(noAddress.tone, 'muted');

  // A send nobody has said anything about yet is not called sent.
  assert.equal(statementDelivery(undefined).label, 'Statement filed, not emailed.');
  assert.equal(statementDelivery({ status: 'sending' }).label, 'Statement being emailed');
});
