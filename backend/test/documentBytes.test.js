// The bytes of a stored PDF, whichever way Mongo handed them back (utils/documentBytes).
//
// This is the one thing the download endpoints ask of a document, and getting it wrong is not a crash:
// it is `Content-Length: undefined` on a real PDF, which is a download a browser reports as broken.
// A lean read answers BSON `Binary`; a normal read answers a Buffer. Both are tested, because the
// statement download is the first and the receipt register the second.
const test = require('node:test');
const assert = require('node:assert/strict');

const { documentBytes } = require('../src/utils/documentBytes');

const PAGE = Buffer.from('%PDF-1.7\n...\n%%EOF', 'latin1');

test('a Buffer is handed back as it is', () => {
  assert.equal(documentBytes(PAGE), PAGE);
});

test('a lean read’s BSON Binary is turned back into bytes, trimmed to its position', () => {
  // What the driver gives for a `Buffer` field on `.lean()`: a byte array plus how much of it is used.
  const padded = Buffer.concat([PAGE, Buffer.alloc(16)]);
  const binary = {
    _bsontype: 'Binary',
    buffer: padded,
    position: PAGE.length,
    value: (asRaw) => (asRaw ? padded : padded.toString('base64')),
  };

  const bytes = documentBytes(binary);
  assert.ok(Buffer.isBuffer(bytes));
  assert.equal(bytes.length, PAGE.length, 'the spare capacity past `position` is not part of the document');
  assert.deepEqual(bytes, PAGE);
  assert.equal(bytes.subarray(0, 4).toString(), '%PDF');
});

test('a mongoose Buffer wrapper is understood, and a typed array too', () => {
  const wrapper = { buffer: PAGE, position: PAGE.length };
  assert.deepEqual(documentBytes(wrapper), PAGE);

  const typed = { buffer: new Uint8Array(PAGE), position: PAGE.length };
  assert.deepEqual(documentBytes(typed), PAGE);
});

test('nothing stored is null, not an empty document', () => {
  assert.equal(documentBytes(null), null);
  assert.equal(documentBytes(undefined), null);
  assert.equal(documentBytes(0), null);
  assert.equal(documentBytes({}), null);
});
