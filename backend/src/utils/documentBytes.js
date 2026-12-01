// The bytes of a stored PDF, whichever way Mongo handed them back.
//
// A document read with `.lean()` does not come back as a Node Buffer: the driver answers a `Buffer`
// field with BSON `Binary` (a `buffer` of bytes plus a `position`). That matters in exactly one
// place — the download sets `Content-Length` from the bytes it is about to send — and `Binary` has
// no `length`, so the header went out as `undefined` and the browser was told a PDF of unknown size
// while the whole file was streamed behind it. One door for both registers, so the statements and
// the receipts cannot disagree about what "the stored bytes" means.
function documentBytes(value) {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value;

  // BSON Binary, as a lean read answers. `value(true)` hands back the raw bytes.
  if (value._bsontype === 'Binary' && typeof value.value === 'function') {
    const bytes = value.value(true);
    return trimToPosition(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), value.position);
  }

  // A mongoose Buffer wrapper (non-lean read) or a plain typed array.
  if (Buffer.isBuffer(value.buffer)) return trimToPosition(value.buffer, value.position);
  if (value.buffer instanceof Uint8Array) return trimToPosition(Buffer.from(value.buffer), value.position);
  return null;
}

// `Binary` may carry spare capacity past `position`; the document is the first `position` bytes.
function trimToPosition(bytes, position) {
  const end = Number(position);
  if (Number.isFinite(end) && end > 0 && end <= bytes.length) return bytes.subarray(0, end);
  return bytes;
}

module.exports = { documentBytes };

