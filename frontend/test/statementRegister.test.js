// What the Statements tab says about each issued statement.
//
// The row is the only place the office can see whether a statement actually reached the member, so
// these are the words it is told: "Emailed" must never stand in for a send that failed, and a
// statement that was never emailed has to say why rather than say nothing.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  emailStatus,
  emailReason,
  matchesStatement,
  searchStatements,
  statementHeading,
  batchTotals,
  batchSentence,
} from '../src/utils/statementRegister.js';

const sent = {
  id: '1',
  memberName: 'Mary Wanjiru',
  regNumber: 'E/1',
  periodLabel: 'Jan 2026 to Mar 2026',
  issuedByName: 'Treasurer',
  size: 20480,
  email: { to: 'mary@example.com', status: 'sent', error: '' },
};
const failed = {
  id: '2',
  memberName: 'Brian Otieno',
  regNumber: 'E/2',
  periodLabel: 'Everything to date',
  size: 1536,
  email: { to: 'brian@example.com', status: 'failed', error: '550: mailbox unavailable' },
};
const notSent = {
  id: '3',
  memberName: 'Nick NoMail',
  regNumber: 'E/3',
  periodLabel: 'Everything to date',
  size: 0,
  email: { to: '', status: 'not_sent', error: 'No email address on file' },
};

test('the three email outcomes are three different labels, and none of them reads as sent', () => {
  assert.deepEqual(emailStatus(sent), { label: 'Emailed', tone: 'ok' });
  assert.deepEqual(emailStatus(failed), { label: 'Email failed', tone: 'alert' });
  assert.deepEqual(emailStatus(notSent), { label: 'Not emailed', tone: 'muted' });
  // An older row with no email block at all is "not emailed", not "emailed".
  assert.equal(emailStatus({ id: '4' }).label, 'Not emailed');
});

test('the reason is shown beside the outcome, because it is what the office acts on', () => {
  assert.equal(emailReason(sent), 'Sent to mary@example.com');
  assert.equal(emailReason(failed), '550: mailbox unavailable');
  assert.equal(emailReason(notSent), 'No email address on file');
  assert.equal(emailReason({ email: { status: 'failed' } }), '');
});

test('a search finds a statement by member, register number, period or who issued it', () => {
  assert.ok(matchesStatement(sent, 'mary'));
  assert.ok(matchesStatement(sent, 'E/1'));
  assert.ok(matchesStatement(sent, 'mar 2026'));
  assert.ok(matchesStatement(sent, 'treasurer'));
  assert.equal(matchesStatement(sent, 'otieno'), false);
  // An empty box is not a filter: clearing it brings the whole register back.
  assert.ok(matchesStatement(sent, '   '));
});

test('searching composes, and a term that matches nothing returns nothing', () => {
  const rows = [sent, failed, notSent];
  assert.deepEqual(searchStatements(rows, 'e/').map((r) => r.id), ['1', '2', '3']);
  assert.deepEqual(searchStatements(rows, 'brian').map((r) => r.id), ['2']);
  assert.deepEqual(searchStatements(rows, 'nobody'), []);
  assert.deepEqual(searchStatements(undefined, 'x'), []);
});

test('a batch is counted by what happened to each member, not by how many were asked for', () => {
  // Four members, four different outcomes. Only `failed` means there is no statement; every other
  // row is on the register, so it counts as issued.
  const totals = batchTotals([
    { status: 'sent' },
    { status: 'email_failed' },
    { status: 'not_sent' },
    { status: 'failed' },
  ]);
  assert.deepEqual(totals, {
    issued: 3,
    emailed: 1,
    emailFailed: 1,
    notEmailed: 1,
    failed: 1,
    asked: 4,
  });

  assert.deepEqual(batchTotals(), { issued: 0, emailed: 0, emailFailed: 0, notEmailed: 0, failed: 0, asked: 0 });
});

test('the batch sentence says what was filed and what actually reached somebody', () => {
  assert.equal(
    batchSentence(batchTotals([{ status: 'sent' }, { status: 'sent' }])),
    '2 statements filed · 2 emailed'
  );
  // A single statement is not "1 statements".
  assert.equal(batchSentence(batchTotals([{ status: 'sent' }])), '1 statement filed · 1 emailed');
  // A member who could not be emailed is counted beside those who were, and a failed document is
  // named separately — it is the only one the office has to do again.
  assert.equal(
    batchSentence(batchTotals([{ status: 'sent' }, { status: 'not_sent' }, { status: 'failed' }])),
    '2 statements filed · 1 emailed · 1 filed without an email · 1 could not be produced'
  );
  // A refusal from the provider is a "filed without an email", not a second kind of nothing.
  assert.equal(
    batchSentence(batchTotals([{ status: 'email_failed' }, { status: 'not_sent' }])),
    '2 statements filed · 0 emailed · 2 filed without an email'
  );
  assert.equal(batchSentence({}), '0 statements filed · 0 emailed');
});


test('the heading says how many statements this is, and whether there are more behind it', () => {
  assert.equal(statementHeading({ shown: 3, total: 3 }), '3 statements');
  assert.equal(statementHeading({ shown: 1, total: 1 }), '1 statement');
  assert.equal(statementHeading({ shown: 2, total: 9 }), 'The newest 2 of 9 statements');
  assert.equal(statementHeading({ shown: 0, total: 0 }), '0 statements');
});
