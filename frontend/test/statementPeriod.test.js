// The period a batch of statements covers, as a body for the API.
//
// It lives beside the query-string version because they answer the same question in two shapes, and
// the batch (POST) and the download (GET) have to agree about what "everything" and "this quarter"
// mean. Getting it wrong here is not a crash: it is thirty statements filed under the wrong heading.
import test from 'node:test';
import assert from 'node:assert/strict';

import { periodBody, periodQuery } from '../src/utils/statementPeriod.js';

test('the whole book asks for nothing, in either shape', () => {
  assert.deepEqual(periodBody('whole'), {});
  assert.deepEqual(periodBody(undefined), {});
  assert.equal(periodQuery('whole'), '');
});

test('a named period is a range, and the query and the body say the same thing', () => {
  assert.deepEqual(periodBody('this-quarter'), { range: 'this-quarter' });
  assert.equal(periodQuery('this-quarter'), '&range=this-quarter');
});

test('a custom period needs a start date, and is the whole book without one', () => {
  assert.deepEqual(periodBody('custom', '', ''), {});
  assert.deepEqual(periodBody('custom', '2026-01-01'), { from: '2026-01-01' });
  assert.deepEqual(periodBody('custom', '2026-01-01', '2026-03-31'), {
    from: '2026-01-01',
    to: '2026-03-31',
  });
  // And the same rules on the query string, which is appended to a URL that already has a `?`.
  assert.equal(periodQuery('custom', '', ''), '');
  assert.equal(periodQuery('custom', '2026-01-01'), '&from=2026-01-01');
  assert.equal(periodQuery('custom', '2026-01-01', '2026-03-31'), '&from=2026-01-01&to=2026-03-31');
});
