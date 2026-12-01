const Counter = require('../models/Counter');

// The serial number on a payment's receipt: R-00001, R-00002, ...
//
// Every payment the office receives is acknowledged with a numbered receipt, and the receipt book is
// one of the books the group keeps. The number is handed out by an atomic counter on the same model
// the member register numbers itself from (models/Counter), so two payments logged in the same
// instant can never be given the same one, and it is handed out when the payment is first stored and
// never again — an edit to the amount does not renumber a receipt somebody may already be holding.
//
// Drawn inside the payment's own transaction when it has one (`session`), so a payment that is
// abandoned gives its number back instead of leaving a hole in the book. Outside a transaction a
// number that is taken and then unused is simply skipped, like a receipt torn out of a paper book:
// the sequence may have a gap, and never repeats.
const RECEIPT_COUNTER = 'receiptNumber';
const RECEIPT_PREFIX = 'R';

// R-00001. Split out so the shape of the number can be tested without a database, and so the prefix
// lives in exactly one place.
function formatReceiptNo(value) {
  return `${RECEIPT_PREFIX}-${String(value).padStart(5, '0')}`;
}

async function nextReceiptNo(session) {
  const updated = await Counter.findOneAndUpdate(
    { name: RECEIPT_COUNTER },
    { $inc: { value: 1 } },
    { upsert: true, new: true, session: session || undefined }
  );
  return formatReceiptNo(updated.value);
}

module.exports = { nextReceiptNo, formatReceiptNo, RECEIPT_PREFIX };
