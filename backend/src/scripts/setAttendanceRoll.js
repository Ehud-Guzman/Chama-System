// Puts members on or off the attendance register — the page the office signs at a meeting
// (Members -> Attendance register) — without changing anything else about them. It also decides
// which line, if any, is printed at the foot of that register, under the alphabet.
//
//   npm run members:roll -- --off "Erick Njogu"                              # shows what it would do
//   npm run members:roll -- --off "Erick Njogu" "Eustace Mugwanja" --apply   # does it
//   npm run members:roll -- --on  "Stanly Gachara" --apply                    # back on the register
//   npm run members:roll -- --last "Isaiah Maina" --apply                     # last line on the register
//   npm run members:roll -- --not-last "Isaiah Maina" --apply                 # back in the alphabet
//
// This is not a resignation and not a deactivation: `active`, his contributions, his fines and
// what the group holds for him are left exactly as they are. It decides two things only — whether
// there is a line on the register for him to sign, and whether that line comes after the alphabet.
// A man who has left is off the register already, by `active`, and does not need this.
//
// Names are matched against the name as stored, ignoring case and repeated spaces (one record in
// the books is "JOHN  C W"). A name it cannot find is printed and the run exits non-zero, so a
// typo cannot quietly do nothing; nothing is written at all unless every name was found.
require('dotenv').config();
const mongoose = require('mongoose');
const Member = require('../models/Member');

const flatten = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();

function readArgs(argv) {
  const apply = argv.includes('--apply');
  // Everything that is not a flag is a name, in the order it was typed.
  const names = argv.filter((arg) => !arg.startsWith('--'));
  // Two questions, each with a yes and a no: is he on the roll at all, and is his line the last on
  // the register. One per run, so a mistyped flag cannot quietly answer both.
  const roll = argv.includes('--on') ? true : argv.includes('--off') ? false : null;
  const foot = argv.includes('--last') ? true : argv.includes('--not-last') ? false : null;
  return { roll, foot, apply, names };
}

function usage() {
  console.log('Put a member on or off the attendance roll without resigning him.\n');
  console.log('  npm run members:roll -- --off "Erick Njogu"                       # look first');
  console.log('  npm run members:roll -- --off "Erick Njogu" "Eustace M." --apply  # do it');
  console.log('  npm run members:roll -- --on  "Stanly Gachara" --apply            # back on\n');
  console.log('And the foot of the register, under the alphabet:\n');
  console.log('  npm run members:roll -- --last "Isaiah Maina" --apply             # last line');
  console.log('  npm run members:roll -- --not-last "Isaiah Maina" --apply         # back in the alphabet\n');
}

async function main() {
  const { roll, foot, apply, names } = readArgs(process.argv.slice(2));
  const asked = (roll === null ? 0 : 1) + (foot === null ? 0 : 1);

  if (asked !== 1 || names.length === 0) {
    usage();
    process.exit(asked === 0 && names.length === 0 ? 0 : 1);
  }

  // One question at a time. `onTheRoll` is short for "the flag being written is the one that says
  // whether he has a line at all"; `want` is the answer to it.
  const onTheRoll = foot === null;
  const want = onTheRoll ? roll : foot;
  const field = onTheRoll ? 'attendanceRoll' : 'attendanceRollLast';
  const is = (member) => (onTheRoll ? member.attendanceRoll !== false : member.attendanceRollLast === true);
  // How a state reads in the print-out, so "already at the foot" does not come out as "already on".
  const said = (value) =>
    onTheRoll ? (value ? 'on the roll' : 'off the roll') : value ? 'at the foot' : 'in the alphabet';

  await mongoose.connect(process.env.MONGO_URI);

  const everyone = await Member.find(
    {},
    { name: 1, regNumber: 1, active: 1, attendanceRoll: 1, attendanceRollLast: 1 }
  );
  const byName = new Map();
  for (const member of everyone) {
    const key = flatten(member.name);
    // Two members with the same name would be a data problem of its own; keeping the first and
    // saying so is better than picking one of them and being wrong half the time.
    if (byName.has(key)) byName.set(key, null);
    else byName.set(key, member);
  }

  const missing = [];
  const ambiguous = [];
  const changes = [];

  for (const typed of names) {
    const member = byName.get(flatten(typed));
    if (member === undefined) missing.push(typed);
    else if (member === null) ambiguous.push(typed);
    else changes.push(member);
  }

  for (const member of changes) {
    const state = is(member) === want ? `already ${said(want)}` : `${said(is(member))} -> ${said(want)}`;
    console.log(`  ${String(member.name).padEnd(24)} ${String(member.regNumber || '(no reg no)').padEnd(10)} ${state}`);
  }

  if (ambiguous.length) {
    console.log(`\nMore than one member is called: ${ambiguous.join(', ')}. Nothing was written.`);
  }
  if (missing.length) {
    console.log(`\nNot on the books: ${missing.join(', ')}. Nothing was written.`);
  }
  if (missing.length || ambiguous.length) {
    await mongoose.disconnect();
    process.exit(1);
  }

  // A line at the foot of a register he has no line on is not a thing, so say so rather than letting
  // the flag look as though it changed the print. It stays set, and shows the day he is back on.
  if (!onTheRoll && want) {
    for (const member of changes.filter((m) => m.attendanceRoll === false)) {
      console.log(`  ${member.name} is off the roll — the foot of the register shows him only if he goes back on.`);
    }
  }

  const toWrite = changes.filter((member) => is(member) !== want);
  if (!apply) {
    console.log(`\nNothing written. ${toWrite.length} change(s). Add --apply to set them.`);
    await mongoose.disconnect();
    return;
  }

  for (const member of toWrite) {
    await Member.updateOne({ _id: member._id }, { $set: { [field]: want } });
  }
  console.log(`\nSet ${toWrite.length}. The attendance register follows on the next print.`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
