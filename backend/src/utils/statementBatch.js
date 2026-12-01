// A batch of statements issued in one press: what may be asked for, and what each member's outcome
// is called.
//
// Kept out of the controller for the reason utils/statementRegister is kept out of its own: these
// are the words the office reads *after* a button emailed a dozen people, and a batch that called a
// provider's refusal "not emailed" — or a document that was never made "filed" — would send somebody
// looking in the wrong place. Pure, so test/statementBatch.test.js can cover the wording with no
// database and no mail server.

// How many members one request may issue statements for.
//
// A ceiling, not a policy. Every member in a batch is a ledger read, a PDF drawn, a document written
// to Mongo and a call to the mail provider — and the screen gives up on a request after twenty
// seconds (frontend/src/services/api). The screen sends its batch in tens, so the office watches a
// number move and no single request runs long enough to be cut off. Twenty-five leaves room for a
// caller that batches deliberately larger, and still refuses to silently truncate anything: a batch
// trimmed to fit would leave members without their statement while the screen said it was done.
const MAX_BATCH = 25;

// The four things that can happen to one member in a batch.
//
//   sent         — the statement is on the register and the provider accepted it
//   email_failed — the statement is on the register; the provider was asked and refused
//   not_sent     — the statement is on the register; there was nobody to ask (no address, emails
//                  switched off, or mail not set up on this deployment)
//   failed       — nothing was filed: the document itself could not be made
//
// Only `failed` means "there is no statement", because it is the only one the office has to do
// again. That is the distinction the register already draws, and the batch must not blur it.
const BATCH_STATUS = {
  SENT: 'sent',
  EMAIL_FAILED: 'email_failed',
  NOT_SENT: 'not_sent',
  FAILED: 'failed',
};

// What one member's delivery means (controllers/member/statementIssue hands back the same three
// facts the register stores).
//
// `attempted` is the whole distinction: the provider was asked (`failed`), or the send never left the
// building (`not_sent` — no address, notifications off, no mail configured). It is deliberately the
// only thing consulted here, so a member who has no address can never be counted as a failed send.
function emailOutcome(delivery) {
  const outcome = delivery || {};
  if (outcome.sent) return BATCH_STATUS.SENT;
  return outcome.attempted ? BATCH_STATUS.EMAIL_FAILED : BATCH_STATUS.NOT_SENT;
}

// The counts the screen's heading and the audit line are both built from.
//
// `issued` is what the register holds after this batch — the number the office can point at — and it
// is every outcome except `failed`, which is the only one that filed nothing.
function batchTotals(results = []) {
  const rows = Array.isArray(results) ? results : [];
  const count = (status) => rows.filter((row) => row && row.status === status).length;
  const emailed = count(BATCH_STATUS.SENT);
  const emailFailed = count(BATCH_STATUS.EMAIL_FAILED);
  const notEmailed = count(BATCH_STATUS.NOT_SENT);
  const failed = count(BATCH_STATUS.FAILED);
  return {
    issued: emailed + emailFailed + notEmailed,
    emailed,
    emailFailed,
    notEmailed,
    failed,
    asked: rows.length,
  };
}

// The ids a batch will be issued to, in the order they were asked for, or the sentence refusing the
// request.
//
// Duplicates are dropped rather than refused: a caller that ticked a member twice means "him, once",
// and two statements in one batch would be two emails of the same document under the same date —
// indistinguishable, in the register, from a mistake.
function readBatchIds(memberIds, limit = MAX_BATCH) {
  const asked = Array.isArray(memberIds) ? memberIds : [];
  const ids = [...new Set(asked.map((id) => String(id || '').trim()).filter(Boolean))];
  if (ids.length === 0) return { error: 'Select at least one member' };
  if (ids.length > limit) {
    return {
      error: `Select no more than ${limit} members at a time — this batch asked for ${ids.length}. Issue the rest in another batch.`,
    };
  }
  return { ids };
}

// One line for the heading of the batch's answer: what was issued, and what of it actually reached
// somebody. Written here rather than in the screen so the sentence and the counts cannot disagree.
function batchSentence(totals = {}) {
  const issued = Number(totals.issued) || 0;
  const emailed = Number(totals.emailed) || 0;
  const notEmailed = (Number(totals.notEmailed) || 0) + (Number(totals.emailFailed) || 0);
  const failed = Number(totals.failed) || 0;
  const parts = [`${issued} statement${issued === 1 ? '' : 's'} filed`, `${emailed} emailed`];
  if (notEmailed > 0) parts.push(`${notEmailed} filed without an email`);
  if (failed > 0) parts.push(`${failed} could not be produced`);
  return parts.join(' · ');
}

module.exports = { MAX_BATCH, BATCH_STATUS, emailOutcome, batchTotals, batchSentence, readBatchIds };
