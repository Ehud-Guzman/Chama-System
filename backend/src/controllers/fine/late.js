// The fines controller, part: late. The automatic §7.5 late-contribution fine.
//
// The rule itself is utils/lateFines and the writing is jobs/lateFineJob; this is the two things a
// person needs from a screen: what the rule would charge right now, and (for the super admin) a run
// on the spot rather than waiting for 02:30.
//
// The preview is built whether or not the rule is switched on, so the office can see who it would
// catch before deciding. It is the same function the job runs, so the list on the screen and the
// fines the night writes can never disagree.
const { loadLateFineState, lateFineType } = require('../../jobs/lateFineJob');
const { executeJob, findDefinition } = require('../../jobs');
const { toEatDateString } = require('../../utils/weekCycle');

const JOB_NAME = 'late-contribution-fines';

// GET /api/fines/late/preview — who the rule would fine, and what that comes to.
async function lateFinePreview(req, res, next) {
  try {
    const { enabled, result } = await loadLateFineState(Date.now());
    const type = await lateFineType();
    const amount = Number(type && type.defaultAmount) || 0;
    res.json({
      enabled,
      fromWeek: result.fromWeek,
      currentWeek: result.currentWeek,
      weeksChecked: result.weeks.length,
      alreadyFined: result.alreadyIssued,
      typeName: type ? type.name : null,
      amount,
      // Whether there is anything to charge under at all: a type with an amount. The panel says so
      // rather than letting the office switch the rule on and find out at 02:30.
      ready: Boolean(type) && amount > 0,
      total: result.due.length * amount,
      due: result.due.map((item) => ({
        key: item.key,
        memberId: item.member._id,
        name: item.member.name,
        regNumber: item.member.regNumber || null,
        week: item.week,
        weekStart: toEatDateString(item.startDate),
        weekEnd: toEatDateString(item.endDate),
        expected: item.expected,
        paid: item.paid,
      })),
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/fines/late/run — the job, now, by hand.
//
// The super admin only: it is the same authority that switches the rule on, and putting it here
// rather than behind the jobs screen means the person who just switched it on can see the backfill
// happen instead of trusting a timer. `force` skips the lease — a person pressing the button is not
// a second instance, and waiting fifteen minutes for a stale lease would look like nothing happened.
async function runLateFineNow(req, res, next) {
  try {
    const definition = findDefinition(JOB_NAME);
    if (!definition) {
      return res.status(404).json({ message: 'The late-contribution job is not registered.' });
    }
    const outcome = await executeJob(definition, {
      trigger: 'manual',
      holder: `user:${req.user._id}`,
      force: true,
    });
    if (!outcome.ok) {
      return res.status(500).json({ message: `The late-contribution run failed: ${outcome.error}` });
    }
    res.json({ ok: true, summary: outcome.summary });
  } catch (err) {
    next(err);
  }
}

module.exports = { lateFinePreview, runLateFineNow, JOB_NAME };
