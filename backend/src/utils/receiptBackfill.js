const Contribution = require('../models/Contribution');
const ContributionType = require('../models/ContributionType');
const Member = require('../models/Member');
const IssuedReceipt = require('../models/IssuedReceipt');
const { nextReceiptNo } = require('./receiptNumber');
const { recordIssuedReceipt } = require('./receiptRegister');
const { resolveSystemActor } = require('./systemActor');
const { getOrCreateSettings } = require('./settings');

// Gives the payments that predate receipts their numbers, and files the pages for the ones that
// already have a number but no page.
//
// Two different jobs, because the books arrive in two different states:
//
//   1. a payment logged before this system had receipts at all: no number, nothing filed. It gets a
//      number now, in payment-date order, so the book reads like a book — R-00001 is the oldest
//      payment, not the luckiest;
//   2. a payment that was numbered where it was written but never had a page filed for it (a week
//      collected in one go, a batch through the grid, the interest on a loan repayment, before those
//      paths filed receipts). It keeps its number — somebody may be holding it — and only the page is
//      filed.
//
// What it will not do is renumber a payment that already has a number. That is the one thing it must
// never do: a number may already be on paper in a member's hand. So if numbers exist, numbering the
// older payments now would put them out of date order, and the run says so and stops unless it is
// explicitly forced (`--force`), in which case the new numbers simply continue after the old ones.
//
// Soft-deleted payments are left alone entirely: money that was taken back out of the books is not
// money anybody should be handed a receipt for.
const NUMBERED = { $exists: true, $nin: [null, ''] };
const UNNUMBERED = { $or: [{ receiptNo: { $exists: false } }, { receiptNo: null }, { receiptNo: '' }] };

function rowOf(contribution, member, type) {
  return {
    id: String(contribution._id),
    date: contribution.date || contribution.createdAt || null,
    memberName: (member && member.name) || '(member not found)',
    regNumber: (member && member.regNumber) || '',
    typeName: (type && type.name) || '',
    amount: Number(contribution.amount) || 0,
    receiptNo: contribution.receiptNo || '',
  };
}

async function backfillReceipts({ apply = false, force = false, auditedAs = null } = {}) {
  const settings = await getOrCreateSettings();
  const chamaName = settings.chamaName || '';

  // Oldest first, and the tie-breakers are there so two runs on the same books number them the same
  // way: a payment on the same day for the same amount is ordered by when it was entered.
  const [existingNumbers, pending, numberedRows] = await Promise.all([
    Contribution.countDocuments({ deleted: false, receiptNo: NUMBERED }),
    Contribution.find({ deleted: false, ...UNNUMBERED })
      .sort({ date: 1, createdAt: 1, _id: 1 })
      .lean(),
    Contribution.find({ deleted: false, receiptNo: NUMBERED }).sort({ date: 1, _id: 1 }).lean(),
  ]);

  const [members, types, filed] = await Promise.all([
    Member.find({}, 'name regNumber').lean(),
    ContributionType.find({}, 'name').lean(),
    IssuedReceipt.find({}, 'contribution').lean(),
  ]);
  const memberById = new Map(members.map((m) => [String(m._id), m]));
  const typeById = new Map(types.map((t) => [String(t._id), t]));
  const filedFor = new Set(filed.map((row) => String(row.contribution)));

  // Numbered, and yet nothing to show for it: the page is what the office actually needs.
  const unfiled = numberedRows.filter((row) => !filedFor.has(String(row._id)));

  const result = {
    apply,
    chamaName,
    existingNumbers,
    pending: pending.map((row) =>
      rowOf(row, memberById.get(String(row.memberId)), typeById.get(String(row.typeId)))
    ),
    unfiled: unfiled.map((row) =>
      rowOf(row, memberById.get(String(row.memberId)), typeById.get(String(row.typeId)))
    ),
    refusal: '',
    numbered: [],
    receiptsFiled: [],
    failures: [],
  };

  // Out-of-order numbering is a decision, not an accident, and it is worked out before the dry run
  // returns: a run that is going to stop says so before the office presses it, not after.
  //
  // The question is not "are there numbers already" but "is anything still unnumbered older than the
  // newest number already handed out". A payment logged today on books that were numbered last month
  // is newer than every number in the book: numbering it keeps the register in date order, and stopping
  // for it would be a refusal about nothing - which is what a group re-running this command after a
  // quiet month would have met every time.
  const newestNumbered = numberedRows[numberedRows.length - 1];
  const newestStamp = newestNumbered ? newestNumbered.date || newestNumbered.createdAt || null : null;
  const olderThanNumbers = pending.filter((row) => {
    const stamp = row.date || row.createdAt;
    return Boolean(newestStamp && stamp && new Date(stamp).getTime() < new Date(newestStamp).getTime());
  });

  if (existingNumbers > 0 && olderThanNumbers.length && !force) {
    result.refusal =
      `${existingNumbers} payment(s) already carry a receipt number, so the ${olderThanNumbers.length} ` +
      'payment(s) still unnumbered that are older than the newest of them cannot be numbered in date ' +
      'order without renumbering a receipt somebody may be holding. Run with --force to number them ' +
      'after the existing ones instead (they will appear in the register out of date order).';
  }

  if (!apply) return result;

  // Job 1: the numbers — unless the refusal above stands. A refusal stops the numbering, never the
  // pages: a numbered payment with no page is the gap the office is here to close, and whether the
  // old payments are numbered out of order afterwards is a separate decision.
  for (const row of result.refusal ? [] : pending) {
    const receiptNo = await nextReceiptNo();
    try {
      // Only onto a payment that still has no number, so two runs at once (the button pressed twice,
      // a terminal left running while somebody presses it) cannot mint two numbers for one payment
      // with the second overwriting the first. The number is already spent by then, and a gap in the
      // book can be explained where two receipts with one number cannot.
      const written = await Contribution.updateOne({ _id: row._id, ...UNNUMBERED }, { $set: { receiptNo } });
      if (!written.modifiedCount) continue;
      row.receiptNo = receiptNo;
      result.numbered.push({
        ...rowOf(row, memberById.get(String(row.memberId)), typeById.get(String(row.typeId))),
        receiptNo,
      });
    } catch (err) {
      result.failures.push({ id: String(row._id), reason: `could not be numbered: ${err.message}` });
    }
  }

  // Job 2: the pages — for the payments just numbered, and for the ones the old write paths left
  // bare. A payment that already carries a number keeps it: somebody may be holding that paper.
  // Resolved once: the entry for every page this run files is credited to `auditedAs` — the super
  // admin who pressed the button, when there is one — and failing that to the account that owns the
  // system, named so the trail says who ran it rather than pretending somebody stood at the counter.
  const creditedTo = auditedAs || (await resolveSystemActor().catch(() => null));
  const toFile = [...pending.filter((row) => row.receiptNo), ...unfiled];
  for (const row of toFile) {
    const member = memberById.get(String(row.memberId));
    const type = typeById.get(String(row.typeId));
    try {
      if (!member) throw new Error('the member no longer exists');
      const already = await IssuedReceipt.findOne({ contribution: row._id }).select('_id');
      if (already) continue;
      const record = await recordIssuedReceipt({
        contribution: row,
        member,
        receiptNo: row.receiptNo,
        chamaName,
        typeName: (type && type.name) || '',
        amount: Number(row.amount) || 0,
        grossAmount: row.grossAmount == null ? null : Number(row.grossAmount),
        fineDeducted: Number(row.fineDeducted) || 0,
        method: row.method,
        note: row.note || '',
        // The day the money was handed over, not the day the page was drawn: the register is read by
        // the date printed on the receipt, and that date has to be the payment's.
        paidAt: row.date || row.createdAt || new Date(),
        // Nobody is named as having issued a page that was filed from the books afterwards: the trail
        // says the run did it, and a name here would be a name that was never at the counter.
        issuedBy: null,
        auditedAs: creditedTo,
      });
      result.receiptsFiled.push({ receiptNo: record.receiptNo, memberName: record.memberName });
    } catch (err) {
      result.failures.push({ id: String(row._id), receiptNo: row.receiptNo || '', reason: err.message });
    }
  }

  return result;
}

// A dropped socket is not a data problem. Every step of this run is safe to repeat - a payment that
// already carries a number is never renumbered, and a page that is already filed is never filed twice -
// so the script that drives it may simply try again. The errors are named here, beside the work that
// survives them, rather than in the script's own regex.
//
// The connection id is either a number ("connection 1 to ...") or a role the driver names in brackets
// ("connection <monitor> to ..."), so the id itself is not narrowed.
const TRANSIENT_DB_ERROR =
  /connection \S+ to \S+ closed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|topology (?:was|is) destroyed|server selection timed out|connection .* timed out/i;
const isTransientDbError = (err) => Boolean(err && TRANSIENT_DB_ERROR.test(String(err.message || err)));

module.exports = { backfillReceipts, isTransientDbError };
