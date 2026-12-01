// Numbers the payments that predate receipts, and files the pages that were never filed with one.
//
//   npm run receipts:backfill               # shows what it would do, writes nothing
//   npm run receipts:backfill -- --apply    # does it
//
// The first run on a group that has been keeping books for a year is the interesting one: every
// payment in the ledger gets a number, oldest first, and the register opens at R-00001 for the
// earliest money the books remember.
//
// Nothing is ever renumbered — a number may already be printed on a receipt in a member's hand — so
// if numbers already exist the run stops and says so. `--apply --force` numbers the older payments
// after the existing ones instead, which is honest but reads out of date order, so it is never the
// default.
require('dotenv').config();
const mongoose = require('mongoose');
const { backfillReceipts } = require('../utils/receiptBackfill');

const day = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '----------');
const money = (value) => Number(value || 0).toLocaleString('en-KE');

function printRow(row) {
  const no = String(row.receiptNo || '—').padEnd(9);
  const who = String(row.memberName || '').slice(0, 24).padEnd(25);
  const fund = String(row.typeName || '').slice(0, 18).padEnd(19);
  console.log(`  ${day(row.date)}  ${no} ${who} ${fund} ${money(row.amount).padStart(10)}`);
}

async function main() {
  const apply = process.argv.includes('--apply');
  const force = process.argv.includes('--force');
  await mongoose.connect(process.env.MONGO_URI);

  const result = await backfillReceipts({ apply, force });

  console.log(`Receipt numbers already on the books: ${result.existingNumbers}`);

  if (result.pending.length) {
    console.log(`\nPayments with no number yet, oldest first (${result.pending.length}):`);
    result.pending.forEach(printRow);
  } else {
    console.log('\nEvery payment on the books already carries a number.');
  }

  if (result.unfiled.length) {
    console.log(`\nNumbered, but with no receipt filed (${result.unfiled.length}):`);
    result.unfiled.forEach(printRow);
  }

  if (result.refusal) {
    // Says what will happen rather than what did: on a dry run this is the warning, on an applied run
    // it is the numbering that was left undone while the pages were still filed.
    console.log(`\nNumbering stopped: ${result.refusal}`);
  }

  if (!apply) {
    const total = result.pending.length + result.unfiled.length;
    if (!total && !result.refusal) {
      console.log('\nNothing to do.');
    } else if (result.refusal) {
      console.log(
        `\nNothing written. A run with --apply would file ${result.unfiled.length} receipt(s) and ` +
          'number nothing: the numbers above are waiting on that decision.'
      );
    } else {
      console.log(
        `\nNothing written. Add --apply to number ${result.pending.length} payment(s) and file ` +
          `${result.unfiled.length + result.pending.length} receipt(s).`
      );
    }
    await mongoose.disconnect();
    return;
  }

  console.log(`\nNumbered ${result.numbered.length} payment(s); filed ${result.receiptsFiled.length} receipt(s).`);
  if (result.failures.length) {
    console.log(`\n${result.failures.length} could not be done:`);
    for (const failure of result.failures) console.log(`  ${failure.id} ${failure.receiptNo} ${failure.reason}`);
  }
  await mongoose.disconnect();
  // A decision still outstanding is an exit code the person running it can see, and a script can stop on.
  if (result.refusal) process.exit(1);
}

main().catch(async (err) => {
  console.error('Failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
