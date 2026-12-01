// Which failures the backfill script is allowed to try again, without a database.
//
// The distinction matters more than it looks. A dropped socket is the network's opinion; a duplicate key
// or a validation failure is a fact about the books. Retrying the second kind would hide a real problem
// behind three attempts and a delay, so the script asks this function before it retries anything - and
// the first message below is the one Atlas actually returned on a live run over an office link.
const test = require('node:test');
const assert = require('node:assert/strict');

const { isTransientDbError } = require('../src/utils/receiptBackfill');

test('a dropped connection is worth trying again', () => {
  const dropped = [
    'connection 1 to 159.143.51.12:27017 closed',
    'connection <monitor> to 159.143.51.12:27017 closed',
    'read ECONNRESET',
    'connect ETIMEDOUT 159.143.51.12:27017',
    'getaddrinfo ENOTFOUND grainscereals.csbsaef.mongodb.net',
    'getaddrinfo EAI_AGAIN cluster0.mongodb.net',
    'MongoServerSelectionError: Server selection timed out after 30000 ms',
    'topology was destroyed',
  ];
  for (const message of dropped) {
    assert.equal(isTransientDbError(new Error(message)), true, message);
  }
});

test('a fact about the books is not', () => {
  const real = [
    'E11000 duplicate key error collection: chama.contributions index: receiptNo_1 dup key',
    'Contribution validation failed: amount: Path `amount` is required.',
    'Cast to ObjectId failed for value "x" at path "_id"',
  ];
  for (const message of real) {
    assert.equal(isTransientDbError(new Error(message)), false, message);
  }
});

test('nothing at all is not a network error', () => {
  // The guard runs in a catch block: an empty throw must fall through to the failure the operator sees,
  // not be swallowed as a retryable one.
  assert.equal(isTransientDbError(null), false);
  assert.equal(isTransientDbError(undefined), false);
  assert.equal(isTransientDbError(new Error()), false);
  assert.equal(isTransientDbError('connection 1 to 1.2.3.4:27017 closed'), true);
});
