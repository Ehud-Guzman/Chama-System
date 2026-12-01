// The automatic late-contribution fine: which member-weeks are late, and what key each fine
// carries. A pure function — nothing here reads or writes the database, so the whole rule can be
// tested without one.
//
// The group's rule (§7.5): the weekly contribution is paid in its week, the week closes on its
// Thursday (utils/weekCycle), and a member who paid **nothing** in a closed week is fined KES 50.
// It is not a second opinion about who is behind — it reads the ledger's own per-week flag,
// `nillFineDue` (utils/memberLedger), which is exactly what the member's page and the treasurer's
// week table already show:
//
//   - the week must have closed. The week running today is never late: its Thursday is still to
//     come, and the first run that can see it is the night after it closes;
//   - the opening week is never fined. Its money is inside each member's carried-in balance, so
//     there is no week to be late for (§7.4 — the baseline is `settled` and carries no fine);
//   - **something** must have been paid. A member who paid part of the week has contributed, and
//     the shortfall is collected as arrears (§7.5's own next sentence), not fined;
//   - a member holding at least the group's money line is not fined. He has put more into the
//     cycle than it has asked of him, and the group's own instruction is that he is not chased —
//     the same line the reminders and every "behind" label read (utils/reminderLimit);
//   - a member who joined after a week closed cannot have missed it, and one who left before it
//     closed is not fined for it (utils/membership).
//
// **Since the week the group carried forward.** With no start week set, the rule reaches back to
// the first week the cycle scores — the week after the opening week — because that is where the
// carried-forward balance stops answering for the weeks and the members' own contributions begin.
// Settings.lateFineFromWeek draws a later line if the committee wants one.
//
// **Once per member per week.** `lateFineKey` is stored on the fine (`Fine.autoKey`) with a unique
// index, so a repeated run, two instances, or a night the server missed and a later night that
// catches up all end with each member-week fined once. A fine somebody voids keeps its key, so a
// waived week is never charged again.
const { weekRange, currentWeekNumber, weeklyAmountForWeek } = require('./weekCycle');
const { membershipEnd } = require('./membership');

// A cycle cannot have more weeks than this waiting to be fined, and a runaway loop must not be
// able to fill the database: 520 weeks is ten years of a chama's Thursdays.
const MAX_WEEKS = 520;

const lateFineKey = (memberId, week) => `late:${memberId}:${week}`;

// The first week a fine may be charged for. Null (or anything unreadable) means the first week the
// cycle scores, and a week the group has not reached yet is kept as it is — it simply leaves
// nothing due until it arrives.
function normaliseFromWeek(value, config) {
  const first = (Number(config && config.cycleStartWeek) || 0) + 1;
  if (value === null || value === undefined || value === '') return first;
  const week = Number(value);
  if (!Number.isInteger(week) || week < 1) return first;
  return Math.max(first, week);
}

function timeOf(value) {
  if (value === null || value === undefined || value === '') return null;
  const at = new Date(value).getTime();
  return Number.isNaN(at) ? null : at;
}

// Which member-weeks are late as at `now`, and have no fine yet.
//
//   members       the members to check (active ones; a member who left is not fined for weeks
//                 after his accounting stopped)
//   ledgers       Map of memberId -> the payload of computeMemberLedger, whose `nillWeeksDueFine`
//                 is the flag being read
//   existingKeys  Set of keys already on a fine, voided ones included
function lateFinesDue({
  members = [],
  ledgers = new Map(),
  config,
  settings = {},
  now = Date.now(),
  existingKeys = new Set(),
}) {
  const fromWeek = normaliseFromWeek(settings.lateFineFromWeek, config);
  const currentWeek = currentWeekNumber(config, now);

  // The weeks that have closed and are not yet behind us: the week running today is not one.
  const weeks = [];
  for (let week = fromWeek; week < currentWeek && weeks.length < MAX_WEEKS; week++) {
    weeks.push(week);
  }

  const due = [];
  let alreadyIssued = 0;

  for (const member of members) {
    const ledger = ledgers.get(String(member._id));
    if (!ledger) continue;
    const flagged = new Set(Array.isArray(ledger.nillWeeksDueFine) ? ledger.nillWeeksDueFine : []);
    if (flagged.size === 0) continue;

    const joinedAt = timeOf(member.joinDate ?? member.createdAt);
    const ended = membershipEnd(member);
    const endedAt = ended ? ended.getTime() : null;
    const rows = new Map((ledger.weeks || []).map((row) => [row.weekNumber, row]));

    for (const week of weeks) {
      if (!flagged.has(week)) continue;
      const range = weekRange(week, config);
      const closedAt = range.endDate.getTime();
      // A member who joined after the week closed cannot have been late for it, and one whose
      // accounting ended before it closed is not fined for a week he was not there for.
      if (joinedAt !== null && joinedAt > closedAt) continue;
      if (endedAt !== null && endedAt < closedAt) continue;

      const key = lateFineKey(member._id, week);
      if (existingKeys.has(key)) {
        alreadyIssued += 1;
        continue;
      }

      const row = rows.get(week);
      due.push({
        member,
        week,
        key,
        startDate: range.startDate,
        endDate: range.endDate,
        // What the week asked, and what he paid in it (nothing, for this to be here at all).
        expected: row ? row.weeklyAmount : weeklyAmountForWeek(config, week),
        paid: row ? row.personalPaid : 0,
      });
    }
  }

  return { fromWeek, currentWeek, weeks, due, alreadyIssued };
}

module.exports = {
  MAX_WEEKS,
  lateFineKey,
  normaliseFromWeek,
  lateFinesDue,
};
