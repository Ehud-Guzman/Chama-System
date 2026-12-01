// The register of issued statements, without a database.
//
// What is checked here is what the office would notice if it were wrong: a statement filed under
// the wrong heading, a file name that no longer matches the one the member was emailed, a search
// that finds the wrong members because a register number was treated as a regular expression, and
// the two sentences that explain why a statement could not be emailed.
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  WHOLE_BOOK,
  statementPeriodLabel,
  statementFileName,
  statementSummary,
  issuedStatementFilter,
  statementEmailRefusal,
} = require('../src/utils/statementRegister');

test('a statement with no period asked for is filed as the whole book, not as blank', () => {
  assert.equal(statementPeriodLabel(null), WHOLE_BOOK);
  assert.equal(statementPeriodLabel(undefined), WHOLE_BOOK);
  // An empty label is a period we could not name; saying "everything to date" is at least true for
  // the whole-book statement, and a blank heading is not.
  assert.equal(statementPeriodLabel({ label: '   ' }), WHOLE_BOOK);
  assert.equal(statementPeriodLabel({ label: 'Jan 2026 to Mar 2026' }), 'Jan 2026 to Mar 2026');
});

test('the file name is the one the member was emailed, so the paper and the register match', () => {
  assert.equal(statementFileName({ regNumber: 'E/1', name: 'Mary Wanjiru' }), 'statement-E-1.pdf');
  assert.equal(statementFileName({ name: 'Mary Wanjiru' }), 'statement-Mary-Wanjiru.pdf');
  assert.equal(statementFileName({}), 'statement-member.pdf');
  assert.equal(statementFileName(null), 'statement-member.pdf');
});

test('a row of the register carries what the screen shows and nothing that would be a download', () => {
  const row = statementSummary({
    _id: 'abc',
    member: 'member-1',
    memberName: 'Mary Wanjiru',
    regNumber: 'E/1',
    periodLabel: 'Jan 2026',
    fileName: 'statement-E-1.pdf',
    size: 4242,
    createdAt: new Date('2026-02-01T09:00:00.000Z'),
    issuedByName: 'Treasurer',
    email: { to: 'mary@example.com', status: 'sent', attempts: 1 },
  });

  assert.equal(row.id, 'abc');
  assert.equal(row.memberId, 'member-1');
  assert.equal(row.periodLabel, 'Jan 2026');
  assert.equal(row.downloadUrl, '/api/reports/statements/abc/pdf');
  assert.equal(row.email.status, 'sent');
  assert.equal(row.email.to, 'mary@example.com');
  // The PDF is its own request: a list of fifty statements must not be fifty attachments wide.
  assert.equal('data' in row, false);
});

test('a statement that was never emailed says so, with the reason, rather than saying nothing', () => {
  const row = statementSummary({ _id: 'abc', memberName: 'X', fileName: 'statement-X.pdf' });
  assert.equal(row.email.status, 'not_sent');
  assert.equal(row.email.attempts, 0);
  assert.equal(row.periodLabel, WHOLE_BOOK);
});

test('the search is text, not a pattern: a register number with a slash finds only itself', () => {
  const filter = issuedStatementFilter({ q: 'E/1' });
  const byName = filter.$or[0].memberName;
  const byReg = filter.$or[1].regNumber;
  assert.equal(byReg.test('E/1'), true);
  assert.equal(byReg.test('E11'), false);
  assert.equal(byName.test('someone E/1'), true);

  // A member called "A. Ochieng": the dot is matched as a character, not as "any character".
  const dotted = issuedStatementFilter({ q: 'A. Ochieng' }).$or[0].memberName;
  assert.equal(dotted.test('A. Ochieng'), true);
  assert.equal(dotted.test('Ax Ochieng'), false);
});

test('one member’s statements are filtered by the member, and a blank search filters nothing', () => {
  assert.deepEqual(issuedStatementFilter({ memberId: 'm1' }), { member: 'm1' });
  assert.deepEqual(issuedStatementFilter({ q: '   ' }), {});
  assert.deepEqual(issuedStatementFilter(), {});
});

test('a member who cannot be emailed is told why, in the sentence both endpoints use', () => {
  assert.equal(statementEmailRefusal(null), 'Member not found');

  const noAddress = statementEmailRefusal({ name: 'Nick NoMail', email: '' });
  assert.match(noAddress, /no usable email address/);
  assert.match(noAddress, /Nick NoMail/);

  const refused = statementEmailRefusal({ name: 'Olive', email: 'not-an-address' });
  assert.match(refused, /no usable email address/);

  const off = statementEmailRefusal({ name: 'Olive', email: 'olive@example.com', emailNotifications: false });
  assert.match(off, /switched email off/);

  assert.equal(statementEmailRefusal({ name: 'Mary', email: 'mary@example.com' }), null);
});
