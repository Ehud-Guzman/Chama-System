const { Schema, model } = require('mongoose');
const { moneySetter, MONEY_MIN, MONEY_MAX } = require('../utils/money');

// One of a member's emergency contacts. Embedded (never its own collection)
// because it only ever belongs to one member and is always read together with
// them.
const NextOfKinSchema = new Schema(
  {
    name: { type: String, default: '', trim: true },
    relationship: { type: String, default: '', trim: true },
    // Not normalized like the member's own phone: this is often a relative's
    // number, which may be a landline or a non-Kenyan mobile.
    phone: { type: String, default: '', trim: true },
    email: { type: String, default: '', trim: true, lowercase: true },
  },
  { _id: false }
);

// The family a member names on the admission form. Embedded, like the next-of-kin
// contacts, because it only ever belongs to one member and is always read with him.
const FamilySchema = new Schema(
  {
    spouseName: { type: String, default: '', trim: true },
    // Names only — the form has four ruled lines for children, but a family is not
    // four, so this is a list.
    children: { type: [String], default: [] },
    fatherName: { type: String, default: '', trim: true },
    motherName: { type: String, default: '', trim: true },
    fatherInLawName: { type: String, default: '', trim: true },
    motherInLawName: { type: String, default: '', trim: true },
  },
  { _id: false }
);

// The applicant's declaration at the foot of the admission form: he has read the
// constitution and accepts the weekly commitment.
const CommitmentSchema = new Schema(
  {
    agreed: { type: Boolean, default: false },
    agreedAt: { type: Date, default: null },
    // The name he signed under, as the paper form has a line for it. The date is
    // the record — "signed" with no date is not a record of anything.
    signedBy: { type: String, default: '', trim: true },
  },
  { _id: false }
);

// One office bearer's signature on the admission, from the form's "for official
// use only" block: name plus the date he signed.
const ApprovalSchema = new Schema(
  {
    role: { type: String, enum: ['chairperson', 'secretary', 'treasurer'], required: true },
    name: { type: String, default: '', trim: true },
    signedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

// A fine paid out of the money the group holds for this member. Dated, because every statement
// asks "what did he hold on that day?" and a running total could not answer it; tied to its fine
// so voiding the fine can give the money back. The fine's own settlement (source: 'balance') is
// the other half of the same entry, written in the same transaction.
const FineDebitSchema = new Schema(
  {
    fineId: { type: Schema.Types.ObjectId, ref: 'Fine', required: true },
    amount: { type: Number, required: true, set: moneySetter, min: MONEY_MIN, max: MONEY_MAX },
    date: { type: Date, required: true },
  },
  { _id: false }
);

const MemberSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    // `unique: true` already creates an index — no need for `index: true` too.
    phone: { type: String, required: true, unique: true, trim: true },
    email: { type: String, default: '', trim: true, lowercase: true },
    // Cloudinary-hosted profile photo. The publicId is kept alongside the URL so
    // the old asset can be deleted when a photo is replaced — otherwise every
    // re-upload leaves an orphan behind in the Cloudinary account.
    photoUrl: { type: String, default: '' },
    photoPublicId: { type: String, default: '' },
    // The people the office calls in an emergency — a spouse, the children, the
    // in-laws. A list, because one contact is rarely enough. Records created
    // before the list existed hold a single object here; every read goes through
    // utils/nextOfKin.nextOfKinList(), which accepts both shapes, so no migration
    // was needed.
    nextOfKin: { type: [NextOfKinSchema], default: [] },
    // --- The rest of the admission form --------------------------------------
    // Personal details it asks for beyond name and phone. All optional: the
    // register already holds members whose paper form never had them filled in.
    dateOfBirth: { type: Date, default: null },
    // Kenyan ID, passport, or "not yet issued" — free text on purpose, and the
    // field the members' area is keyed on: a member opens his own record, the
    // documents and the constitution by typing this number
    // (utils/nationalId.js normalises it, utils/publicAccess.js checks it).
    //
    // The index is declared at the bottom of this file: a *partial unique* index
    // over non-empty values, so one ID really can only belong to one member even
    // when two requests arrive together, while the notes ("not yet issued") that
    // share this column stay unconstrained.
    nationalId: { type: String, default: '', trim: true },
    physicalAddress: { type: String, default: '', trim: true },
    // Spouse, children, parents and in-laws, as the form's family section asks.
    family: { type: FamilySchema, default: () => ({}) },
    commitment: { type: CommitmentSchema, default: () => ({}) },
    // Chairperson, secretary, treasurer — "membership approved by" on the form.
    approvals: { type: [ApprovalSchema], default: [] },
    // Late-contribution and fine reminder emails. On by default: the point of
    // collecting an email is to use it. Off for a member who asks us to stop.
    emailNotifications: { type: Boolean, default: true },
    regNumber: { type: String, unique: true, sparse: true },
    notes: { type: String, default: '', maxlength: 2000 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    active: { type: Boolean, default: true },
    // Whether his line is printed on the attendance register the office signs at a meeting
    // (Members -> Attendance register). On by default: a member who is still here is expected at
    // the meeting.
    //
    // Off is for a member who has *not* left and must not sign: the client's roll ends where
    // it ends, or a name was struck off it. It says nothing about his money — contributions, fines,
    // what the group holds for him and his being a member all stand exactly as they are, because
    // `active` is what says a man has gone. Resigning takes him off the register too, without this.
    attendanceRoll: { type: Boolean, default: true },
    // Whether his line is printed at the foot of the register, after the alphabet (Members ->
    // Attendance register). The group's own register is read down the alphabet and ends with one
    // man's name, and the printed page is checked against that book line by line — so the line the
    // office always signs off under has to be the last on the page, not wherever his surname files
    // him.
    //
    // Off for everyone else, which is everyone: the register is the alphabet, then whoever the
    // office has put at the foot of it. Set by `npm run members:roll -- --last "<name>" --apply`.
    attendanceRollLast: { type: Boolean, default: false },
    // Anchor for this member's own weekly-contribution schedule (week 1 starts here).
    joinDate: { type: Date, default: Date.now },
    // What the member's paper-ledger balance was when the week cycle opened
    // (verified per member at the audit). Everything the cycle computes sits on
    // top of it, which is how a member's "money" starts where the old sheet
    // left him instead of restarting at zero.
    // Rounded to two decimal places on every write (utils/money) so a figure that
    // has been through a division cannot drift.
    openingBalance: {
      type: Number,
      default: 0,
      set: moneySetter,
      min: MONEY_MIN,
      max: MONEY_MAX,
    },
    // Free text for where that figure came from (e.g. "audit 19-Aug-2026").
    openingBalanceNote: { type: String, default: '' },
    // Fines paid out of his balance (see FineDebitSchema). The ledger engine subtracts these from
    // what the group holds for him; every place that projects a member for a balance has to
    // include this field.
    fineDebits: { type: [FineDebitSchema], default: [] },
    resignedAt: { type: Date, default: null },
    // The day he was made inactive, by resigning or by being deactivated. His accounting stops on
    // it (utils/membership): no more tea, no more missed weeks. Cleared if he is reactivated.
    deactivatedAt: { type: Date, default: null },
    resignationReason: { type: String, default: '' },
    // How what he held and what he owed were dealt with when he left ("paid out Ksh 12,400 by M-Pesa,
    // his Ksh 300 fine taken from it"). Asked for whenever he leaves holding money or owing fines,
    // because resigning changes nothing about either and nothing else records what became of them.
    resignationSettlement: { type: String, default: '', maxlength: 500 },
  },
  { timestamps: true }
);

// One ID, one member — enforced by the database rather than only by the
// read-then-write check in the controller (two concurrent creates could both pass
// that and store the same number, after which the gate has to refuse both).
// `partialFilterExpression` leaves the blank values and the free-text notes
// ("not yet issued") out of it; the gate's exact-match lookup rides this index.
MemberSchema.index(
  { nationalId: 1 },
  {
    unique: true,
    partialFilterExpression: { nationalId: { $type: 'string', $gt: '' } },
    name: 'nationalId_unique_nonempty',
  }
);

// The member list: active rows, sorted by name.
MemberSchema.index({ active: 1, name: 1 });

module.exports = model('Member', MemberSchema);
