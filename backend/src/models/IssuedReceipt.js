const { Schema, model } = require('mongoose');

// A receipt the office issued for a payment — kept as it was issued, not re-drawn later.
//
// A receipt is the paper a member walks away with: proof of what he handed over, on what day, for
// which fund. So the copy kept here has to be the copy that was printed and emailed, not a page
// re-drawn from the contribution a fortnight later — by then the amount may have been corrected, or
// the fund renamed, and a receipt that changes after the fact is not a receipt.
//
// The bytes live in the database for statements (models/IssuedStatement): a statement re-drawn later
// says what the ledger says *then*, which is not the paper the member is holding. A receipt is
// different, and it is kept differently on purpose: everything printed on one is copied into this
// row — the number, the member, the fund, the amount, the method, the day, and the group's name as it
// stood at the time — so the page can be drawn again from the row, identical, without storing a
// 90 KB PDF for every payment the group will ever take. What a receipt has to be faithful to is its
// own figures, and those are here.
const IssuedReceiptSchema = new Schema(
  {
    // The payment this acknowledges. Indexed rather than unique: a payment has one receipt in
    // practice, but a torn one reissued by hand must not be impossible to file.
    contribution: { type: Schema.Types.ObjectId, ref: 'Contribution', required: true, index: true },
    receiptNo: { type: String, required: true, trim: true, index: true },

    member: { type: Schema.Types.ObjectId, ref: 'Member', required: true, index: true },
    memberName: { type: String, required: true, trim: true, maxlength: 200 },
    regNumber: { type: String, default: '', trim: true },
    // The group's name as it stood when the receipt was issued, so renaming the group in Settings
    // does not re-issue last year's receipts under a name they never carried.
    chamaName: { type: String, default: '', trim: true, maxlength: 200 },

    // What the money was for, in the words printed on the receipt.
    typeName: { type: String, default: '', trim: true, maxlength: 200 },
    amount: { type: Number, required: true },
    // What was physically handed over, and how much of it went to his fines instead (the same two
    // figures the statement prints against a payment). Both null/zero on an ordinary payment.
    grossAmount: { type: Number, default: null },
    fineDeducted: { type: Number, default: 0 },
    method: { type: String, enum: ['cash', 'bank', 'mobile', 'other'], required: true },
    // The M-Pesa or bank line pasted beside the payment, when there was one — the evidence that the
    // money arrived, kept on the receipt that quotes it.
    note: { type: String, default: '', maxlength: 2000 },
    paidAt: { type: Date, required: true },

    issuedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    issuedByName: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

// The register: newest first (what the Receipts tab shows), and one member's own receipts.
IssuedReceiptSchema.index({ createdAt: -1 });
IssuedReceiptSchema.index({ member: 1, createdAt: -1 });

module.exports = model('IssuedReceipt', IssuedReceiptSchema);
