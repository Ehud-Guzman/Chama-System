// The reports controller, part: receipts. controllers/reportController.js is the index the routes use.

const IssuedReceipt = require('../../models/IssuedReceipt');
const { receiptSummary, receiptDocument, receiptFileName, issuedReceiptFilter } = require('../../utils/receiptRegister');
const { contributionReceiptPdfBuffer } = require('../../utils/contributionReceiptPdf');

// The receipts the office has issued — the register behind Reports → Receipts.
//
// Every payment now leaves a numbered receipt behind (controllers/contributionDocuments), and the
// two things a member may come back with are "I never got it" and "this is not what I paid". Both are
// answered from here: the list to find the number he is reading out, and the download to see the page
// exactly as it was issued — not a fresh render of a contribution that has been edited since.

const LIST_LIMIT = 100;
const MAX_LIMIT = 500;

// GET /api/reports/receipts?memberId=&q=&limit= — ADMIN, TREASURER.
async function issuedReceipts(req, res, next) {
  try {
    const requested = Number(req.query.limit);
    const limit = Number.isFinite(requested) && requested > 0 ? Math.min(requested, MAX_LIMIT) : LIST_LIMIT;
    const filter = issuedReceiptFilter({ memberId: req.query.memberId, q: req.query.q });

    // Two queries rather than one: `total` is how many receipts match, which is what the screen says
    // when it shows only the newest hundred. Without it, "100" reads as "that is all there has ever
    // been".
    const [rows, total] = await Promise.all([
      IssuedReceipt.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      IssuedReceipt.countDocuments(filter),
    ]);

    res.json({ receipts: rows.map(receiptSummary), total, limit });
  } catch (err) {
    next(err);
  }
}

// GET /api/reports/receipts/:id/pdf — ADMIN, TREASURER.
//
// Drawn from the register row, not from the payment: the row holds what was printed when the receipt
// was handed over, so a figure corrected on the contribution since then cannot reprint a different
// paper (see models/IssuedReceipt).
async function downloadIssuedReceipt(req, res, next) {
  try {
    const record = await IssuedReceipt.findById(req.params.id).lean();
    if (!record) {
      return res.status(404).json({ message: 'That receipt is no longer in the register' });
    }

    const pdf = await contributionReceiptPdfBuffer(receiptDocument(record), record.chamaName || undefined);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${receiptFileName(record)}"`);
    res.setHeader('Content-Length', pdf.length);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
}

module.exports = { issuedReceipts, downloadIssuedReceipt, LIST_LIMIT, MAX_LIMIT };
