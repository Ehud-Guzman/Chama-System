const { backfillReceipts } = require('../utils/receiptBackfill');
const { checkPassword, refuseUnlessConfirmed } = require('../utils/reauth');
const { logAudit } = require('../utils/auditLogger');
const { logEvent } = require('../middleware/requestLogger');

// Numbering the payments that predate receipts, from the Control Room.
//
// The same job as `npm run receipts:backfill`, for the case that script cannot serve: a host with no
// shell, and an office line that drops halfway through a run. It is the same function underneath
// (utils/receiptBackfill) rather than a second implementation, so what the button does and what the
// command does cannot drift apart — the command stays the better way to do it when there is a terminal
// open, because it can be read line by line, oldest first, before anything is written.
//
// Two views of it:
//
//   * GET  — a look. Writes nothing, and says what a run would do, including the one case where it
//            would refuse to number anything.
//   * POST — the run. This is the one that cannot be taken back: a number, once handed out, is never
//            renumbered, so it asks for the password again and is audited as a whole as well as per
//            receipt.
//
// The pages it files are credited to the super admin who pressed it (utils/receiptRegister takes
// `auditedAs`), so the trail names the person who ran the sweep rather than an unnamed system.

const SAMPLE = 10;

// One in flight at a time in this process. The numbering write is guarded on "still unnumbered" so two
// runs cannot overwrite each other's numbers, but they would still spend numbers on the same payments
// and file the same pages twice over; a second press is simply told to wait.
let running = false;

function windowOf(rows) {
  if (!rows.length) return { count: 0, oldest: null, newest: null, sample: [] };
  return {
    count: rows.length,
    oldest: rows[0].date || null,
    newest: rows[rows.length - 1].date || null,
    sample: rows.slice(0, SAMPLE).map((row) => ({
      id: row.id,
      date: row.date || null,
      memberName: row.memberName,
      typeName: row.typeName,
      amount: row.amount,
      receiptNo: row.receiptNo || '',
    })),
  };
}

// What the screen is shown, from what the run returned. The rows themselves are summarised: a group
// with four hundred payments in the book before receipts existed does not need four hundred rows on a
// page it only reads to see whether anything needs doing.
function summaryOf(result) {
  return {
    existingNumbers: result.existingNumbers,
    pending: windowOf(result.pending),
    unfiled: windowOf(result.unfiled),
    refusal: result.refusal || '',
    numbered: result.numbered.length,
    receiptsFiled: result.receiptsFiled.length,
    failures: result.failures.slice(0, 20),
  };
}

// GET /api/superadmin/receipts/backfill
async function look(req, res, next) {
  try {
    res.json(summaryOf(await backfillReceipts({ apply: false })));
  } catch (err) {
    next(err);
  }
}

// POST /api/superadmin/receipts/backfill { password, force }
async function run(req, res, next) {
  try {
    if (running) {
      return res.status(409).json({
        message: 'A sweep is already running. Give it a moment and look again.',
        code: 'already_running',
      });
    }

    const confirmed = await checkPassword(req);
    if (refuseUnlessConfirmed(confirmed, res)) return;

    running = true;
    try {
      const result = await backfillReceipts({
        apply: true,
        force: req.body?.force === true,
        auditedAs: req.user._id,
      });

      // What is left, read back after the run rather than worked out from what it did: the panel shows
      // this response as the state of the books, and "3 payments numbered, 3 still waiting" because the
      // reply repeated the plan it started from is exactly the kind of number somebody reads twice.
      const after = await backfillReceipts({ apply: false });

      // One entry for the run, on top of the one each receipt files: the receipts say what was filed,
      // this says who did it and how many.
      if (result.numbered.length || result.receiptsFiled.length || result.failures.length) {
        await logAudit({
          action: 'update',
          entityType: 'System',
          entityId: req.user._id,
          performedBy: req.user._id,
          after: {
            action: 'receipts-backfill',
            existingNumbers: result.existingNumbers,
            numbered: result.numbered.length,
            receiptsFiled: result.receiptsFiled.length,
            failures: result.failures.length,
            refused: result.refusal || '',
            forced: req.body?.force === true,
          },
        });
      }
      logEvent('receipts_backfilled', {
        rid: req.id,
        userId: String(req.user._id),
        numbered: result.numbered.length,
        filed: result.receiptsFiled.length,
        failures: result.failures.length,
      });

      res.json({
        ok: result.failures.length === 0,
        ...summaryOf(after),
        numbered: result.numbered.length,
        receiptsFiled: result.receiptsFiled.length,
        failures: result.failures.slice(0, 20),
        before: { pending: result.pending.length, unfiled: result.unfiled.length },
      });
    } finally {
      running = false;
    }
  } catch (err) {
    next(err);
  }
}

module.exports = { look, run };
