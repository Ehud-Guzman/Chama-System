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
const { backfillReceipts, isTransientDbError } = require('../utils/receiptBackfill');

const day = (value) => (value ? new Date(value).toISOString().slice(0, 10) : '----------');
const money = (value) => Number(value || 0).toLocaleString('en-KE');

function printRow(row) {
  const no = String(row.receiptNo || '—').padEnd(9);
  const who = String(row.memberName || '').slice(0, 24).padEnd(25);
  const fund = String(row.typeName || '').slice(0, 18).padEnd(19);
  console.log(`  ${day(row.date)}  ${no} ${who} ${fund} ${money(row.amount).padStart(10)}`);
}

async function run() {
  const apply = process.argv.includes('--apply');
  const force = process.argv.includes('--force');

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

// A dropped connection over an office link is not a reason to hand the office a half-finished register and
// a stack trace. Nothing this command writes depends on a previous attempt having finished - a payment that
// already carries a number keeps it, a page already filed is not filed twice, and a payment that was numbered
// but lost its page on the way is exactly what the next run looks for - so a dropped socket is tried again.
const ATTEMPTS = 3;

async function main(attempt = 1) {
  try {
    if (mongoose.connection.readyState !== 1) await mongoose.connect(process.env.MONGO_URI);
    await run();
  } catch (err) {
    if (attempt < ATTEMPTS && isTransientDbError(err)) {
      console.log(
        `\nThe connection to the database dropped (${err.message}). Nothing written so far depends on this ` +
          `run finishing, so it is being tried again from where it stopped (${attempt + 1} of ${ATTEMPTS}).`
      );
      await mongoose.disconnect().catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
      return main(attempt + 1);
    }
    throw err;
  }
}

main().catch(async (err) => {
  console.error('Failed:', err.message);
  if (isTransientDbError(err)) {
    console.error(
      `The connection dropped on every one of ${ATTEMPTS} attempts. Whatever it managed to write is safe to ` +
        'leave: run the same command again and it finishes the rest, or run it from a machine nearer the database.'
    );
  }
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
