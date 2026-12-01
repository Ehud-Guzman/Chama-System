// A batch of statements, without a database or a mail server.
//
// These are the words the office reads after a button emailed a dozen people. What must not happen is
// a refusal from the provider being counted as "not emailed" (or the other way round), or a document
// that was never made being counted as filed — each sends somebody looking in the wrong place.
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_BATCH,
  BATCH_STATUS,
  emailOutcome,
  batchTotals,
  batchSentence,
  readBatchIds,
} = require('../src/utils/statementBatch');

test('only a refusal counts as a failed email; nobody being asked is its own outcome', () => {
  assert.equal(emailOutcome({ sent: true, attempted: true }), BATCH_STATUS.SENT);
  assert.equal(emailOutcome({ sent: false, attempted: true }), BATCH_STATUS.EMAIL_FAILED);
  assert.equal(emailOutcome({ sent: false, attempted: false }), BATCH_STATUS.NOT_SENT);
  // A delivery object that says nothing is not a sent email.
  assert.equal(emailOutcome(undefined), BATCH_STATUS.NOT_SENT);
  assert.equal(emailOutcome({}), BATCH_STATUS.NOT_SENT);
});

test('a batch is counted by what happened to each member', () => {
  const totals = batchTotals([
    { status: 'sent' },
    { status: 'email_failed' },
    { status: 'not_sent' },
    { status: 'failed' },
  ]);
  assert.deepEqual(totals, { issued: 3, emailed: 1, emailFailed: 1, notEmailed: 1, failed: 1, asked: 4 });
  // Every outcome except `failed` leaves a statement on the register.
  assert.equal(totals.issued, totals.asked - totals.failed);
  assert.deepEqual(batchTotals(), { issued: 0, emailed: 0, emailFailed: 0, notEmailed: 0, failed: 0, asked: 0 });
});

test('the sentence says what was filed and what actually reached somebody', () => {
  assert.equal(batchSentence(batchTotals([{ status: 'sent' }, { status: 'sent' }])), '2 statements filed · 2 emailed');
  assert.equal(batchSentence(batchTotals([{ status: 'sent' }])), '1 statement filed · 1 emailed');
  assert.equal(
    batchSentence(batchTotals([{ status: 'sent' }, { status: 'not_sent' }, { status: 'failed' }])),
    '2 statements filed · 1 emailed · 1 filed without an email · 1 could not be produced'
  );
  assert.equal(
    batchSentence(batchTotals([{ status: 'email_failed' }, { status: 'not_sent' }])),
    '2 statements filed · 0 emailed · 2 filed without an email'
  );
});

test('a batch is named one by one, and the same member twice is still one statement', () => {
  assert.deepEqual(readBatchIds(['a', 'b', 'a']), { ids: ['a', 'b'] });
  assert.deepEqual(readBatchIds([' a ', '', null]), { ids: ['a'] });
  assert.match(readBatchIds([]).error, /Select at least one member/);
  assert.match(readBatchIds(undefined).error, /Select at least one member/);
});

test('a batch larger than one request allows is refused, with the numbers in the sentence', () => {
  const ids = Array.from({ length: MAX_BATCH + 1 }, (_, i) => `m${i}`);
  const read = readBatchIds(ids);
  assert.match(read.error, new RegExp(`no more than ${MAX_BATCH}`));
  assert.match(read.error, new RegExp(String(MAX_BATCH + 1)));
  assert.match(read.error, /another batch/);
  // Exactly the ceiling is allowed: a limit that refused its own number would be a limit nobody could
  // reach.
  assert.equal(readBatchIds(ids.slice(0, MAX_BATCH)).ids.length, MAX_BATCH);
});
