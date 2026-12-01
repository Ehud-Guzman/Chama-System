// The automatic late-contribution fine.
//
// The committee's rule (§7.5): the weekly contribution is paid in its week, the week closes on its
// Thursday, and a member who paid nothing in a closed week is fined KES 50 under the "Late
// contribution" fine type. This job reads the books, asks the rule in utils/lateFines which
// member-weeks are late, and writes the fines.
//
// **It reports every night and fines only when told to.** The same principle as the reminder sweep
// and Settings.autoSettleFines: a deploy must never begin charging the membership on its own.
// `Settings.lateFineEnabled` is off by default, and switching it on reaches back only as far as
// `Settings.lateFineFromWeek` — by default the first week the cycle scores, i.e. the week after the
// carried-forward opening week. While it is off the job still works out who would be fined and
// says so in its run record, which is how the committee sees the rule before it is live.
//
// **It is safe to run every night, and twice at once.** Each fine carries a key (member + week) in
// `Fine.autoKey` with a unique index, so a repeated run, two instances, or a night the server
// missed and a later night that catches up all end with each member-week fined once. A fine
// somebody voids keeps its key, so a waived fine is not issued again.
//
// The fine is an ordinary one: it appears under Fines like a manual fine, is emailed to the member
// as one (when mail is set up), and is paid down the way any fine is — by a payment, or out of a
// contribution when Settings.autoSettleFines is on.
const Member = require('../models/Member');
const Contribution = require('../models/Contribution');
const ContributionType = require('../models/ContributionType');
const Fine = require('../models/Fine');
const FineType = require('../models/FineType');
const { computeMemberLedger } = require('../utils/memberLedger');
const { bucketForType } = require('../utils/ledgerTypes');
const { getOrCreateSettings } = require('../utils/settings');
const { resolveConfig, toEatDateString } = require('../utils/weekCycle');
const { lateFinesDue } = require('../utils/lateFines');
const { logAudit, snapshot } = require('../utils/auditLogger');
const { announceFineIssued } = require('../utils/fineEmails');
const { resolveSystemActor } = require('../utils/systemActor');
const { logEvent } = require('../middleware/requestLogger');

const STARTER_NAME = 'Late contribution';
const ROLE = 'late_contribution';

// The fine type this job issues: the one that carries the role, else the starter type by name
// (which then takes the role, so a later rename does not break it).
async function lateFineType() {
  const held = await FineType.findOne({ autoRole: ROLE, active: true });
  if (held) return held;
  const starter = await FineType.findOne({ name: STARTER_NAME, active: true });
  if (!starter) return null;
  await FineType.updateMany({ _id: { $ne: starter._id }, autoRole: ROLE }, { $set: { autoRole: null } });
  starter.autoRole = ROLE;
  await starter.save();
  return starter;
}

// Reads the books and works out who is late. Shared by the nightly job and by the settings screen's
// preview, so both always see the same list.
async function loadLateFineState(now = Date.now()) {
  const settings = await getOrCreateSettings();
  const config = resolveConfig(settings);
  const enabled = Boolean(settings.lateFineEnabled);

  // Active members only: somebody who has left is not fined for weeks after he went (the ledger
  // stops his accounting on the day he was made inactive, utils/membership).
  //
  // `openingBalance` and `fineDebits` are on the projection because the money line is measured
  // against what the group actually holds for him: without them every member would read as holding
  // nothing, and the members the group chose to leave alone would be fined.
  const members = await Member.find({ active: true })
    .select(
      'name regNumber phone email emailNotifications joinDate createdAt active deactivatedAt resignedAt updatedAt openingBalance fineDebits'
    )
    .sort({ name: 1 })
    .lean();
  const memberIds = members.map((m) => m._id);

  const [types, contributions, existing] = await Promise.all([
    ContributionType.find().select('name isGroupFund isWeekly').lean(),
    memberIds.length === 0
      ? Promise.resolve([])
      : Contribution.find({ memberId: { $in: memberIds }, deleted: false })
          .select('memberId typeId amount grossAmount fineDeducted date')
          .lean(),
    // Voided fines included: a key that has been used stays used.
    Fine.find({ autoKey: { $exists: true } })
      .select('autoKey')
      .lean(),
  ]);

  const typeById = new Map(types.map((t) => [String(t._id), t]));
  const contributionsByMember = new Map();
  for (const c of contributions) {
    const type = typeById.get(String(c.typeId));
    const key = String(c.memberId);
    const list = contributionsByMember.get(key);
    const annotated = {
      ...c,
      bucket: bucketForType(type),
      isGroupFund: Boolean(type && type.isGroupFund),
    };
    if (list) list.push(annotated);
    else contributionsByMember.set(key, [annotated]);
  }

  const ledgers = new Map();
  for (const member of members) {
    ledgers.set(
      String(member._id),
      computeMemberLedger({
        member,
        contributions: contributionsByMember.get(String(member._id)) || [],
        config,
        now,
      })
    );
  }

  const result = lateFinesDue({
    members,
    ledgers,
    config,
    settings,
    now,
    existingKeys: new Set(existing.map((fine) => fine.autoKey)),
  });

  return { settings, config, enabled, members, ledgers, result };
}

// Why this member-week is being charged, in the words the office and the member both need: the
// week, the Thursday it closed on, and the fact that nothing came in.
function fineReason(item) {
  return (
    `Week ${item.week}: no contribution paid by the Thursday the week closed `
    + `(${toEatDateString(item.endDate)}) — §7.5 late-contribution fine`
  );
}

// Writes one late fine, dated to the Thursday the week it is about closed on. Returns
// `{ fine, created: false }` when another run got there first — a duplicate key is a race that
// ended the way it should have, not a failure.
async function createLateFine({ item, type, actorId }) {
  const amount = Number(type.defaultAmount) || 0;
  try {
    const fine = await Fine.create({
      memberId: item.member._id,
      typeId: type._id,
      amount,
      remaining: amount,
      reason: fineReason(item),
      date: item.endDate,
      issuedBy: actorId,
      autoKey: item.key,
      weekNumber: item.week,
    });
    await logAudit({
      action: 'create',
      entityType: 'Fine',
      entityId: fine._id,
      performedBy: actorId,
      after: snapshot(fine),
    });
    return { fine, created: true };
  } catch (err) {
    if (err?.code === 11000) return { fine: null, created: false };
    throw err;
  }
}

// The nightly run. It always writes a run record — including the nights it charges nobody, and
// especially while the rule is switched off, because "0 fines" and "the rule is off" look
// identical in a summary that only counts fines.
async function runLateFineJob({ trigger = 'schedule', now = Date.now() } = {}) {
  const { enabled, members, result } = await loadLateFineState(now);

  const summary = {
    trigger,
    enabled,
    fromWeek: result.fromWeek,
    currentWeek: result.currentWeek,
    weeksChecked: result.weeks.length,
    membersChecked: members.length,
    alreadyFined: result.alreadyIssued,
    late: result.due.length,
    issued: 0,
  };

  if (!enabled) {
    summary.note =
      `Switched off: ${result.due.length} late member-week(s) would be fined if it were on `
      + '(Settings → Late contribution fine).';
    return summary;
  }
  if (result.due.length === 0) {
    summary.note = `Nothing to fine: no closed week from week ${result.fromWeek} is unpaid.`;
    return summary;
  }

  const type = await lateFineType();
  if (!type) {
    summary.note = 'There is no active "Late contribution" fine type, so nothing was issued.';
    return summary;
  }
  const amount = Number(type.defaultAmount) || 0;
  if (!(amount > 0)) {
    summary.note = `The "${type.name}" fine type has no amount, so nothing was issued.`;
    return summary;
  }

  const actor = await resolveSystemActor();
  const issued = [];

  for (const item of result.due) {
    const { fine, created } = await createLateFine({ item, type, actorId: actor._id });
    if (!created) {
      summary.alreadyFined += 1;
      continue;
    }
    issued.push({ member: item.member.name, week: item.week, fineId: String(fine._id) });
    // Told by email like any fine, but never awaited: the job must not depend on a mail server.
    Fine.findById(fine._id)
      .populate('memberId', 'name phone regNumber')
      .populate('typeId', 'name')
      .lean()
      .then((populated) => announceFineIssued({ fine: populated, member: item.member, performedBy: actor._id }))
      .catch((err) => logEvent('late_fine_notice_failed', { error: err.message }, 'warn'));
  }

  summary.issued = issued.length;
  summary.amount = amount;
  summary.creditedTo = actor.email || null;
  summary.sample = issued.slice(0, 25);
  logEvent('late_fines_issued', {
    trigger,
    count: issued.length,
    amount,
    fromWeek: result.fromWeek,
  });
  return summary;
}

module.exports = { runLateFineJob, lateFineType, loadLateFineState, createLateFine, fineReason };

