// What a payment leaves behind: a numbered receipt and a statement, both filed, and the statement
// sent to the member.
//
// The office used to log a payment and tell the member in passing. What he actually needs is the two
// documents a payment produces — a receipt proving what he handed over, and a statement of where his
// money stands after it — and the group needs both to exist afterwards, in one place it can find
// them, whatever happened to the email.
//
// Order matters here and it is deliberate:
//
//   1. the receipt's number is minted where the payment is written (models/Contribution), so the
//      number is never guessed and never reused;
//   2. the receipt is drawn and filed;
//   3. the statement is drawn and filed;
//   4. the statement is emailed, in the background, because the payment is already committed and a
//      slow mail server must not hold up the treasurer's screen (the same rule utils/fineEmails
//      follows for the fines a payment clears).
//
// Nothing in here throws: the caller is holding a committed payment, and a broken PDF or a refused
// message must be a line in the answer, never a failed request that makes the treasurer think the
// money did not go in.

const { getOrCreateSettings } = require('../utils/settings');
const { recordIssuedReceipt, receiptSummary } = require('../utils/receiptRegister');
const { statementSummary, markStatementEmail } = require('../utils/statementRegister');
const { cleanEmail } = require('../utils/mailer');
const { logEvent } = require('../middleware/requestLogger');
const { issueFiledStatement, sendFiledStatement, statementSendRefusal } = require('./member/statementIssue');

// The words on the statement's register row that explain where it came from. A statement filed by a
// payment and one the office pressed "send" on are both statements, but only one of them has a
// receipt beside it, and the office should be able to see which.
function statementNote(receiptNo, contribution) {
  const when = contribution && contribution.date ? new Date(contribution.date) : new Date();
  const day = when.toISOString().slice(0, 10);
  return `Filed with the payment of ${day}${receiptNo ? ` (receipt ${receiptNo})` : ''}`;
}

// Whether the statement that follows a payment is emailed by itself.
//
// On by default, because that is what the flow is for — the member is told his statement exists and is
// handed it. `STATEMENT_EMAILS=off` turns off only that automatic send, the way `FINE_EMAILS=off`
// does for the fines a payment clears: the rehearsal suite sets it so a run never depends on
// somebody's mailbox, and a deployment can set it while it is being set up. The statements are filed
// either way — what this switch governs is only whether somebody is written to unasked.
//
// The batch in Reports is deliberately not governed by it: that is a person pressing a button.
function automaticStatementEmails() {
  return String(process.env.STATEMENT_EMAILS || '').trim().toLowerCase() !== 'off';
}

async function issuePaymentDocuments(options) {
  // The last line of defence: the caller is holding a committed payment, so even a failure in the
  // setup this module does (reading the settings, say) is reported rather than raised.
  try {
    return await issueDocuments(options);
  } catch (err) {
    logEvent(
      'payment_documents_failed',
      { member: String(options.member && options.member._id), error: err.message },
      'error'
    );
    return {
      receipt: null,
      statement: null,
      email: { status: 'not_sent', to: '', error: '' },
      error: err.message,
    };
  }
}

// `statement: false` is the receipt-only mode, for the payments that arrive in dozens at once.
//
// A week collected from the whole group, or a batch typed into the logging grid, is one action by the
// office but one payment per member — so every row gets its own receipt, and none of them gets a
// statement. A statement is the ledger to date for one member, filed and emailed when he hands money
// over at the counter; drawing thirty-two of them inside one request would hold the treasurer's screen
// for a minute and write thirty-two emails nobody asked for. What those rows need is the paper that
// proves what each member handed over, and that is the receipt.
async function issueDocuments({
  contribution,
  member,
  type,
  issuedBy = null,
  settings = null,
  mail = true,
  statement = true,
}) {
  const result = { receipt: null, statement: null, email: { status: 'not_sent', to: '', error: '' }, error: '' };
  const problems = [];

  const resolved = settings || (await getOrCreateSettings());
  const receiptNo = contribution.receiptNo || '';
  const typeName = (type && type.name) || '';

  // ------------------------------------------------------------------ the receipt
  try {
    const paidAt = contribution.date || contribution.createdAt || new Date();
    const record = await recordIssuedReceipt({
      contribution,
      member,
      receiptNo,
      // The group's name as it stands now, copied in so the page keeps saying who issued it even if
      // the group is renamed later.
      chamaName: resolved.chamaName || '',
      typeName,
      amount: Number(contribution.amount) || 0,
      grossAmount: contribution.grossAmount == null ? null : Number(contribution.grossAmount),
      fineDeducted: Number(contribution.fineDeducted) || 0,
      method: contribution.method,
      note: contribution.note || '',
      paidAt,
      issuedBy,
    });
    result.receipt = receiptSummary(record.toObject ? record.toObject() : record);
  } catch (err) {
    problems.push(`the receipt could not be filed (${err.message})`);
  }

  // ---------------------------------------------------------------- the statement
  if (statement) {
    try {
      const issued = await issueFiledStatement({
        member,
        period: null,
        issuedBy,
        note: statementNote(receiptNo, contribution),
      });
      result.statement = statementSummary(issued.record.toObject ? issued.record.toObject() : issued.record);
      if (mail) {
        result.email = queueStatementEmail({
          record: issued.record,
          pdf: issued.pdf,
          member,
          settings: resolved,
          send: automaticStatementEmails(),
        });
      }
    } catch (err) {
      problems.push(`the statement could not be filed (${err.message})`);
    }
  }

  if (problems.length) {
    result.error = problems.join('; ');
    // An issue that left the books without a document is worth a line in the request log: the
    // payment itself succeeded, so nothing else will ever report this.
    logEvent(
      'payment_documents_failed',
      { member: String(member._id), receipt: receiptNo, error: result.error },
      'error'
    );
  }

  return result;
}

// The email is decided now and started now, but not waited for. `sending` is the honest answer at
// the moment the payment is answered: nobody has been asked yet. The register's own status moves to
// `sent` or `failed` when the send finishes, which is where the office reads it later.
function queueStatementEmail({ record, pdf, member, settings, send = true }) {
  if (!send) {
    // Switched off for this deployment: the statement is filed, and the register says why nobody was
    // written to rather than leaving a blank where a reason belongs.
    const error =
      'Automatic statement emails are switched off on this deployment (STATEMENT_EMAILS=off). The statement is filed.';
    void markStatementEmail(record, { status: 'not_sent', error });
    return { status: 'not_sent', to: '', error };
  }

  const refusal = statementSendRefusal(member);
  if (refusal) {
    // Nothing to send and nothing to wait for: recorded straight away, so the register says why.
    void markStatementEmail(record, { status: 'not_sent', error: refusal });
    return { status: 'not_sent', to: '', error: refusal };
  }

  const to = cleanEmail(member.email);
  void sendFiledStatement({ record, pdf, member, settings, automatic: true }).catch((err) => {
    logEvent('statement_email_failed', { member: String(member._id), error: err.message }, 'error');
  });
  return { status: 'sending', to, error: '' };
}

module.exports = { issuePaymentDocuments, statementNote };
