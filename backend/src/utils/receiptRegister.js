const IssuedReceipt = require('../models/IssuedReceipt');
const { logAudit } = require('./auditLogger');
const { resolveSystemActor } = require('./systemActor');
const { logEvent } = require('../middleware/requestLogger');

// The register of receipts the office has issued: what was received, from whom, for which fund, and
// the numbered paper the member walked away with.
//
// One module rather than the same six fields written out in the issue step, the list and the
// download — because the row the office reads on the Receipts tab, the file name and the line the
// screen shows after a payment are what let somebody holding a receipt match it to a row here, and
// three copies of that mapping is two chances for them to disagree.

// `receipt-R-00012.pdf`. The member's own download and the copy kept here carry the same name, so
// two files with the same paper in them cannot be mistaken for two receipts.
function receiptFileName(receiptLike) {
  const source = (receiptLike && (receiptLike.receiptNo || receiptLike.contribution)) || 'receipt';
  const slug = String(source).replace(/[^a-z0-9]+/gi, '-');
  return `receipt-${slug}.pdf`;
}

// A row of the register, as the API hands it over: everything the screen shows.
function receiptSummary(doc) {
  if (!doc) return null;
  const id = String(doc._id || doc.id || '');
  return {
    id,
    receiptNo: doc.receiptNo || '',
    memberId: doc.member ? String(doc.member) : null,
    memberName: doc.memberName || '',
    regNumber: doc.regNumber || '',
    contributionId: doc.contribution ? String(doc.contribution) : null,
    typeName: doc.typeName || '',
    amount: Number(doc.amount) || 0,
    grossAmount: doc.grossAmount == null ? null : Number(doc.grossAmount),
    fineDeducted: Number(doc.fineDeducted) || 0,
    method: doc.method || '',
    note: doc.note || '',
    paidAt: doc.paidAt || null,
    issuedAt: doc.createdAt || null,
    issuedByName: doc.issuedByName || '',
    fileName: receiptFileName(doc),
    downloadUrl: id ? `/api/reports/receipts/${id}/pdf` : '',
  };
}

// What the receipt page is drawn from — the row's own figures, not the payment's, so a payment
// corrected after the receipt was handed over does not reprint a different paper (see
// models/IssuedReceipt for why a receipt is kept this way and a statement is kept as bytes).
function receiptDocument(doc) {
  if (!doc) return null;
  return {
    receiptNo: doc.receiptNo || '',
    memberName: doc.memberName || 'Member',
    regNumber: doc.regNumber || '',
    typeName: doc.typeName || '',
    amount: Number(doc.amount) || 0,
    grossAmount: doc.grossAmount == null ? null : Number(doc.grossAmount),
    fineDeducted: Number(doc.fineDeducted) || 0,
    method: doc.method || '',
    note: doc.note || '',
    paidAt: doc.paidAt || doc.createdAt || new Date(),
    issuedByName: doc.issuedByName || '',
  };
}

// The filter behind the Receipts list: everything, one member's receipts, or a search over the
// number, the name and the fund printed on the receipt.
//
// The search is escaped rather than passed through: a receipt number such as `R-00012` would
// otherwise be a perfectly good regular expression, and a member called `A. Ochieng` would match far
// more than himself.
function issuedReceiptFilter({ memberId = null, q = '' } = {}) {
  const filter = {};
  if (memberId) filter.member = memberId;
  const term = String(q || '').trim();
  if (term) {
    const safe = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(safe, 'i');
    filter.$or = [{ receiptNo: rx }, { memberName: rx }, { regNumber: rx }, { typeName: rx }];
  }
  return filter;
}

// Files one receipt. The figures are copied out of the payment at the moment it is filed, so the
// register row — not the payment — is what the page is drawn from afterwards.
//
// `issuedBy` is the person who took the money, and it is printed on nothing: it is the trail that
// records the issue. When there is no such person — a run that files pages for payments already on
// the books (utils/receiptBackfill) — the entry is credited to `auditedAs`, or failing that to the
// account that owns the system (utils/systemActor), so the register is never a set of papers nobody
// can account for. A database with no accounts at all is the one case where there is nobody to name,
// and then the issue is reported in the request log rather than written as an entry with no actor.
async function recordIssuedReceipt({
  contribution,
  member,
  receiptNo,
  chamaName = '',
  typeName = '',
  amount,
  grossAmount = null,
  fineDeducted = 0,
  method,
  note = '',
  paidAt,
  issuedBy = null,
  auditedAs = null,
}) {
  const record = await IssuedReceipt.create({
    contribution: contribution._id || contribution,
    receiptNo: receiptNo || (contribution && contribution.receiptNo) || '',
    member: member._id,
    memberName: member.name || 'Member',
    regNumber: member.regNumber || '',
    chamaName: String(chamaName || '').trim(),
    typeName: String(typeName || '').trim(),
    amount: Number(amount) || 0,
    grossAmount: grossAmount == null ? null : Number(grossAmount),
    fineDeducted: Number(fineDeducted) || 0,
    method,
    note: String(note || '').trim(),
    paidAt: paidAt ? new Date(paidAt) : new Date(),
    issuedBy: issuedBy ? issuedBy._id : null,
    issuedByName: (issuedBy && (issuedBy.name || issuedBy.email)) || '',
  });

  // The trail records the issue: which number, for whom, for how much.
  const performer =
    issuedBy || auditedAs || (await resolveSystemActor().catch(() => null));
  if (performer) {
    await logAudit({
      action: 'create',
      entityType: 'IssuedReceipt',
      entityId: record._id,
      performedBy: performer._id || performer,
      after: receiptSummary(record.toObject ? record.toObject() : record),
    });
  } else {
    logEvent('receipt_not_audited', { receipt: record.receiptNo, member: String(member._id) }, 'error');
  }

  return record;
}

module.exports = {
  receiptFileName,
  receiptSummary,
  receiptDocument,
  issuedReceiptFilter,
  recordIssuedReceipt,
};
