const { Schema, model } = require('mongoose');

// Singleton document — one row holds group-wide identity info.
// No multi-tenant support, so there is never more than one of these.
const SettingsSchema = new Schema(
  {
    // The single-row marker.
    //
    // A unique key plus an upsert is what makes "there is only ever one Settings
    // document" true *in the database*. Two concurrent cold starts used to be able
    // to create two rows, and since this document holds the week anchor, the weekly
    // amount and the tea, a second row would mean members' arrears differing
    // between requests depending on which row a query happened to return.
    key: { type: String, required: true, unique: true, default: 'main' },
    chamaName: { type: String, required: true, trim: true, default: 'Our Chama' },
    constitution: { type: String, default: '' },
    // The two statements the members' page prints under the group's totals.
    // Blank means "use the published constitution's own Chapter 2 wording" — see
    // utils/groupIdentity — so the page always has a statement to show even
    // before anyone has typed one in.
    vision: { type: String, default: '' },
    mission: { type: String, default: '' },
    // The group's logo, shown beside its name on the public page. Uploaded to
    // Cloudinary like member photos (utils/cloudinary → uploadGroupLogo) and kept
    // here as the URL plus the publicId that replacing or removing it needs.
    logoUrl: { type: String, default: '' },
    logoPublicId: { type: String, default: '' },
    // First week the group-wide weekly reconciliation should evaluate. Weeks
    // before this are pre-tracking history (e.g. a bulk paper-ledger import
    // that only gives a cumulative snapshot, not a per-week breakdown) and
    // would otherwise show as false "everyone defaulted" for every one of
    // them. Null means reconcile from each member's own join date, as before.
    weeklyTrackingStartDate: { type: Date, default: null },
    // --- Week cycle (the group-wide 1,400 / 100 maths) -----------------------
    // Friday that week `cycleStartWeek` begins on. Pinned once by
    // getOrCreateSettings() and never moved: it is the reference every
    // historical week number is counted from.
    weekAnchorDate: { type: Date, default: null },
    // Week number the anchor belongs to — 92 at go-live, +1 every Friday after.
    cycleStartWeek: { type: Number, default: 92 },
    // Required personal contribution per week (constitution §7.1).
    weeklyAmount: { type: Number, default: 1500 },
    // `weeklyAmount` is the amount the cycle OPENED with. A rise is a dated entry here and applies from its week
    // onward, never to the weeks before it (utils/weeklyAmounts). `fromWeek` is a week number; the rest is the
    // record of who changed it, when and why.
    weeklyAmountChanges: {
      type: [
        new Schema(
          {
            fromWeek: { type: Number, required: true, min: 1 },
            amount: { type: Number, required: true, min: 1 },
            changedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
            changedAt: { type: Date, default: Date.now },
            reason: { type: String, default: '', maxlength: 300 },
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    // Tea Fund contribution per week. Tracked on its own and never mixed into a
    // member's personal figures — the fund belongs to the Group (§7.2).
    chaiAmount: { type: Number, default: 100 },
    // Whether money logged against a member first pays down his pending fines.
    //
    // OFF, and it is meant to be: this is the one switch in the API that changes
    // what the books say about money that has not been paid yet. Off, the books
    // behave exactly as they always have — what the member hands over is his
    // contribution, and a fine is cleared by hand from his page (Fines → Pay).
    // On, a payment is split: the fines come off first, and the week is still
    // credited the full cash the member actually handed over (utils/memberLedger
    // reads grossAmount for that), so his weekly figures do not move — only the
    // fine stops showing as outstanding.
    //
    // It exists as a setting rather than a constant because it is the committee's
    // call, not a developer's, and because a deploy must never be able to change
    // figures on its own.
    autoSettleFines: { type: Boolean, default: false },
    // The automatic late-contribution fine (§7.5): KES 50 for a closed week whose contribution
    // was never paid.
    //
    // **OFF by default, and that is the point.** This is the only switch in the system that
    // charges members money with nobody pressing anything, so a deploy carrying this code must
    // change nothing until the committee decides it should. While it is off the nightly job still
    // works out who would be fined and says so in its run record, which is how the office can see
    // the rule before it is live (Settings → Late contribution fine, and
    // `npm run job:late-fines`).
    //
    // On, it is charged once per member per week, under the "Late contribution" fine type
    // (FineType.autoRole), for the weeks the ledger itself flags — a closed week with nothing paid
    // in it, to a member below the group's money line (utils/reminderLimit). It is worked out every
    // night after the week's Thursday has passed, and again whenever the system wakes.
    lateFineEnabled: { type: Boolean, default: false },
    // The first week the automatic fine may be charged for. Null means the first week the cycle
    // actually scores — the week after the carried-forward opening week — so switching the rule on
    // reaches back over every closed week of the cycle from there, which is what the group asked
    // for, while the opening week's own money (already inside each member's carried-in balance)
    // can never be fined. Set it to a later week to draw a line under the past.
    lateFineFromWeek: { type: Number, default: null },
    // Whether a member's own passbook asks for the phone number registered on his record as well as
    // his ID. The ID is a number that is on a card and in other people's phones, so on its own it is
    // a weak door to a member's balance. Off by default and switched on by the super admin once the
    // register's phone numbers are right: turned on by a deploy, it would lock out every member
    // whose number on file is out of date.
    passbookPhoneCheck: { type: Boolean, default: false },
    // How many reminder emails one member may be sent per contribution week.
    //
    // One is the default, and it is a policy rather than a technical limit: a member who is
    // behind stays behind until he pays, so a sweep every Sunday plus a treasurer pressing send
    // whenever the screen is open would tell him the same thing four times in a month. After the
    // first, the message stops being a reminder and becomes the reason he stops reading them.
    //
    // 0 means no limit, and that is a real choice for a group that wants to nag. The window is
    // the group's own week (Friday → Thursday, utils/weekCycle), read back from the audit trail
    // each send writes (utils/reminderLog) — so nothing here has to be reset on a Friday, and a
    // member emailed before the cap existed is counted rather than forgotten.
    //
    // The cap never stops the fine emails: those are a record of something that happened to him,
    // not a nudge, and they are named separately in the trail.
    reminderMaxPerWeek: { type: Number, default: 1, min: 0 },
    // Who the group stops chasing: a member holding at least this much is not told he is behind.
    //
    // A member who brought a hundred thousand into the cycle and then missed a Thursday is behind by
    // the week-by-week count, and only by it — he has paid in more than the cycle has asked of him.
    // Emailing him about one closed week is how a chama teaches its best-paying members to stop
    // reading its emails, so the reminders screen and the weekly sweep leave him alone while his
    // money stays above this line (see utils/reminderLimit for the whole rule).
    //
    // The figure is measured **in the week the books opened** (`reminderMoneyLimitWeek`), because
    // the line moves: `weeklyAmount` is added every week after it, so week 92 reads 114,600, week 93
    // reads 116,100, and so on. A fixed figure would stop excluding anybody within a fortnight.
    //
    // The default is this group's own number at week 92 — the same way 1,400, 100 and 92 are the
    // constitution's figures — and it is editable, because it is a policy and not arithmetic.
    // 0 switches the rule off: every member who is behind is told, whatever he holds.
    //
    // It touches nothing else. His passbook still reports the week he missed (that is his record),
    // his fines are still emailed (a fine is not a weekly nudge), and no figure in the books moves.
    reminderMoneyLimit: { type: Number, default: 114600, min: 0 },
    // The week `reminderMoneyLimit` was measured in. Null means the cycle's own opening week, which
    // is what a group that has only ever typed one number gets.
    reminderMoneyLimitWeek: { type: Number, default: null },
    // Whether two-factor authentication is in use at all.
    //
    // OFF by default, and that is the point: the feature is built and ready, but until the
    // committee decides it wants it, nobody is asked for a code and nobody can enrol. One switch,
    // in one place, that a super admin controls - rather than a feature that quietly starts
    // challenging people because a deploy carried new code.
    //
    // While it is off, an account that had already enrolled is not challenged either: "off" has to
    // mean off, or the switch is decoration. Their enrolment is kept, not deleted, so turning it
    // back on restores exactly the state it was in - the panel says how many accounts that affects
    // before anybody flips it.
    // Spending above this needs the minute that approved it written on the expense. 0 = off (the
    // default: nobody is stopped until the group has chosen a figure).
    expenseApprovalLimit: { type: Number, default: 0, min: 0 },
    twoFactorAuthEnabled: { type: Boolean, default: false },
    // --- Super-admin controls (the Control Room, controllers/groupControlController) ------------
    // Maintenance mode: while on, every account except the super admin can read but not write,
    // and the app says why. For the hour a restore or a correction is being done.
    maintenanceMode: { type: Boolean, default: false },
    maintenanceMessage: { type: String, default: '', maxlength: 300 },
    maintenanceSince: { type: Date, default: null },
    // The books are closed up to and including this day. Anybody but the super admin is refused
    // when they add, change or remove money dated on or before it; the super admin may go
    // through it with a written reason, which the audit trail keeps. Null means nothing is locked.
    lockedThrough: { type: Date, default: null },
    lockReason: { type: String, default: '', maxlength: 300 },
    // Feature switches. All ON by default, so a deploy carrying this code changes nothing.
    // They sit here rather than in environment variables so the super admin can flip them
    // without a redeploy.
    membersAreaEnabled: { type: Boolean, default: true },
    fineEmailsEnabled: { type: Boolean, default: true },
    reminderEmailsEnabled: { type: Boolean, default: true },
    constitutionVotingEnabled: { type: Boolean, default: true },
    // Scheduled jobs the super admin has paused (by name). A paused job is skipped by the timer
    // and can still be run by hand.
    pausedJobs: { type: [String], default: [] },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

module.exports = model('Settings', SettingsSchema);
