const FineType = require('../models/FineType');

// The type the automatic late-contribution fine is charged under (§7.5), and the amount it opens
// with. Seeded rather than left to be typed in, because the nightly rule needs somewhere to hang a
// fine the moment the group switches it on — the same reason the disciplinary types are seeded.
//
// 50 is the constitution's figure. It is a starting value, not a constant: the amount is edited
// under Settings → Fine types like any other, and the job reads it from the type on every run.
// A type that already exists is never touched beyond taking the role, so a group that has renamed
// or re-priced it keeps its own words and its own figure.
const LATE_CONTRIBUTION_NAME = 'Late contribution';
const LATE_CONTRIBUTION_ROLE = 'late_contribution';
const DEFAULT_LATE_FINE_AMOUNT = 50;

async function seedLateContributionFine() {
  await FineType.updateOne(
    { name: LATE_CONTRIBUTION_NAME },
    {
      $setOnInsert: {
        name: LATE_CONTRIBUTION_NAME,
        description:
          'The §7.5 fine for a contribution week that closed with nothing paid in it. Charged by the system once the group switches the rule on.',
        category: 'financial',
        defaultAmount: DEFAULT_LATE_FINE_AMOUNT,
        active: true,
      },
    },
    { upsert: true }
  );

  // The job finds its type by role first, so the role has to be on exactly one row.
  const held = await FineType.findOne({ autoRole: LATE_CONTRIBUTION_ROLE });
  if (!held) {
    await FineType.updateOne(
      { name: LATE_CONTRIBUTION_NAME },
      { $set: { autoRole: LATE_CONTRIBUTION_ROLE } }
    );
  }
}

module.exports = {
  seedLateContributionFine,
  LATE_CONTRIBUTION_NAME,
  LATE_CONTRIBUTION_ROLE,
  DEFAULT_LATE_FINE_AMOUNT,
};
