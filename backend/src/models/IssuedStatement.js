const { Schema, model } = require('mongoose');

// A statement the office issued to a member — kept as it was issued, not re-drawn later.
//
// The complaint this answers: the office pressed "Email statement", the screen said it had gone,
// and there was nowhere to see it again. A statement is a document the member may hold in his
// hand, so the copy that was sent has to be retrievable exactly as it was sent — a fresh render
// a fortnight later says what his ledger says today, which is not the paper he is holding.
//
// The bytes live in the database for the same reason models/ChamaDocument does: the API runs on
// hosts with an ephemeral filesystem, so a file written to disk would disappear on the next
// deploy and would not survive a backup/restore either. `data` is `select: false`, so a list of
// statements never drags its PDFs along with it; only the download asks for them.
//
// The member's name and register number are copied in beside the reference. A statement is a
// record of something that happened: if the member is later renamed (or taken off the register)
// the issued document must still say who it was issued to.
const IssuedStatementSchema = new Schema(
  {
    member: { type: Schema.Types.ObjectId, ref: 'Member', required: true, index: true },
    memberName: { type: String, required: true, trim: true, maxlength: 200 },
    regNumber: { type: String, default: '', trim: true },

    // What the statement covers, in the words printed on it. "Everything to date" is the
    // whole-book statement — the one with no period asked for — and is the default for exactly
    // that reason: a client that issues without a period still files something readable.
    periodLabel: { type: String, default: 'Everything to date', trim: true, maxlength: 200 },
    periodFrom: { type: Date, default: null },
    periodTo: { type: Date, default: null },

    fileName: { type: String, required: true, trim: true },
    mimeType: { type: String, default: 'application/pdf' },
    size: { type: Number, default: 0 },
    data: { type: Buffer, required: true, select: false },

    issuedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    issuedByName: { type: String, default: '', trim: true },
    // Why it was issued at all, when the office typed something — blank is the ordinary case.
    note: { type: String, default: '', trim: true, maxlength: 500 },

    // How the email went. `not_sent` is the honest answer for a member with no address, one who
    // has switched emails off, or a deployment with no mail set up — and it is kept apart from
    // `failed`, which means the provider was asked and refused. The two have different fixes, so
    // they are different values.
    email: {
      to: { type: String, default: '', trim: true },
      status: { type: String, enum: ['sent', 'failed', 'not_sent'], default: 'not_sent' },
      error: { type: String, default: '' },
      attempts: { type: Number, default: 0 },
      lastAttemptAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

// The register: newest first (what the Reports tab shows), and one member's own statements.
IssuedStatementSchema.index({ createdAt: -1 });
IssuedStatementSchema.index({ member: 1, createdAt: -1 });

module.exports = model('IssuedStatement', IssuedStatementSchema);
