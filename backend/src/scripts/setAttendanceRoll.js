// Puts members on or off the attendance roll — the sheet the office ticks at a meeting
// (Members -> Attendance sheet) — without changing anything else about them.
//
//   npm run members:roll -- --off "Erick Njogu"                              # shows what it would do
//   npm run members:roll -- --off "Erick Njogu" "Eustace Mugwanja" --apply   # does it
//   npm run members:roll -- --on  "Stanly Gachara" --apply                    # back on the sheet
//
// This is not a resignation and not a deactivation: `active`, his contributions, his fines and
// what the group holds for him are left exactly as they are. It decides one thing only — whether
// there is a line on the sheet for the pen to tick. A man who has left is off the sheet already,
// by `active`, and does not need this.
//
// Names are matched against the name as stored, ignoring case and repeated spaces (one record in
// the books is "JOHN  C W"). A name it cannot find is printed and the run exits non-zero, so a
// typo cannot quietly do nothing; nothing is written at all unless every name was found.
require('dotenv').config();
const mongoose = require('mongoose');
const Member = require('../models/Member');

const flatten = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();

function readArgs(argv) {
  const want = argv.includes('--on') ? true : argv.includes('--off') ? false : null;
  const apply = argv.includes('--apply');
  // Everything that is not a flag is a name, in the order it was typed.
  const names = argv.filter((arg) => !arg.startsWith('--'));
  return { want, apply, names };
}

async function main() {
  const { want, apply, names } = readArgs(process.argv.slice(2));

  if (want === null || names.length === 0) {
    console.log('Put a member on or off the attendance roll without resigning him.\n');
    console.log('  npm run members:roll -- --off "Erick Njogu"                       # look first');
    console.log('  npm run members:roll -- --off "Erick Njogu" "Eustace M." --apply  # do it');
    console.log('  npm run members:roll -- --on  "Stanly Gachara" --apply            # back on\n');
    process.exit(want === null && names.length === 0 ? 0 : 1);
  }

  await mongoose.connect(process.env.MONGO_URI);

  const everyone = await Member.find({}, { name: 1, regNumber: 1, active: 1, attendanceRoll: 1 });
  const byName = new Map();
  for (const member of everyone) {
    const key = flatten(member.name);
    // Two members with the same name would be a data problem of its own; keeping the first and
    // saying so is better than picking one of them and being wrong half the time.
    if (byName.has(key)) byName.set(key, null);
    else byName.set(key, member);
  }

  const wanted = want ? 'on' : 'off';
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
    const was = member.attendanceRoll !== false;
    const state = was === want ? `already ${wanted}` : `${was ? 'on' : 'off'} -> ${wanted}`;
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

  const toWrite = changes.filter((member) => (member.attendanceRoll !== false) !== want);
  if (!apply) {
    console.log(`\nNothing written. ${toWrite.length} change(s). Add --apply to set them.`);
    await mongoose.disconnect();
    return;
  }

  for (const member of toWrite) {
    await Member.updateOne({ _id: member._id }, { $set: { attendanceRoll: want } });
  }
  console.log(`\nSet ${toWrite.length}. The attendance sheet follows on the next print.`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('Failed:', err.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
