const { Schema, model } = require('mongoose');

const FineTypeSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
    description: { type: String, default: '' },
    active: { type: Boolean, default: true }, // soft-delete flag, same pattern as ContributionType
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    // 'financial' = treasurer-issued fines (late payment, etc.). 'disciplinary'
    // = conduct infractions issued by the disciplinary officer (lateness,
    // absence, phone use in meetings...) — kept separate so each role only
    // ever sees/issues the types that belong to it.
    category: { type: String, enum: ['financial', 'disciplinary'], default: 'financial' },
    // Pre-set penalty for this type, e.g. Ksh 50 for Lateness — lets the
    // disciplinary officer just pick a type and a date, no amount to type in.
    defaultAmount: { type: Number, default: 0 },
    // Which automatic rule owns this type, if any. `late_contribution` is the type
    // jobs/lateFineJob issues for the §7.5 fine: it is looked up by this role first, so renaming
    // the type — or re-pricing it under Settings → Fine types — never breaks the rule. Null for
    // every type a person picks by hand.
    autoRole: { type: String, default: null },
  },
  { timestamps: true }
);

// The automatic rules look their type up by role.
FineTypeSchema.index({ autoRole: 1 });

module.exports = model('FineType', FineTypeSchema);
