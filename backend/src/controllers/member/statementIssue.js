// The members' controller, part: issuing a statement. controllers/memberController.js is the index
// the routes use.
//
// Issuing a statement used to be one route's private business (POST /api/members/:id/statement/email).
// It is now done from three places — that route, the Reports batch that sends a statement to
// everybody, and the payment that issues one as it is logged — so the drawing, the filing and the
// email live here once. Two of those three would otherwise drift into filing a document under a
// different heading or counting an unemailable member as a failed send.

const { getOrCreateSettings } = require('../../utils/settings');
const { memberStatementPdfBuffer } = require('../../utils/memberStatementPdf');
const {
  recordIssuedStatement,
  markStatementEmail,
  statementFileName,
  statementEmailRefusal,
} = require('../../utils/statementRegister');
const {
  assertMailConfigured,
  cleanEmail,
  buildStatementEmail,
  describeMailError,
  sendMail,
} = require('../../utils/mailer');
const { logAudit } = require('../../utils/auditLogger');
const { buildPublicProfile } = require('./profile');

// The member's own copy of his statement, as bytes: the one his passbook downloads, which does not
// name the Tea Fund. Built from the same profile and the same renderer as the download, so what is
// emailed and filed is what the office would hand over.
async function buildMemberStatement({ member, period = null }) {
  const settings = await getOrCreateSettings();
  const profile = await buildPublicProfile(member, { self: true, period });
  const pdf = await memberStatementPdfBuffer(profile, settings.chamaName);
  const periodLabel = profile.period?.label || period?.label || '';
  return { settings, profile, pdf, periodLabel };
}

// Files one statement, and hands back the document it filed.
//
// Filed before anything is mailed, on purpose: a provider that refuses the message must not take
// the document with it, and a statement the office has issued has to be findable afterwards
// whatever happened at the mail provider.
async function issueFiledStatement({ member, period = null, issuedBy = null, note = '' }) {
  const { settings, profile, pdf, periodLabel } = await buildMemberStatement({ member, period });
  const record = await recordIssuedStatement({
    member,
    period,
    pdf,
    fileName: statementFileName(profile),
    issuedBy,
    note,
  });
  return { record, pdf, periodLabel, settings };
}

// Why this member cannot be sent one right now, or null when he can — mail not set up first (a
// deployment question, which no member's record can fix), then the member's own reason. The same
// order the endpoint has always used, so a member is never told two different things.
function statementSendRefusal(member) {
  try {
    assertMailConfigured();
  } catch (err) {
    return err.message;
  }
  return statementEmailRefusal(member);
}

// Emails a statement that is already on the register, and records how it went.
//
// Never throws: the caller may be a payment that is already committed or a batch working through a
// list, and neither is improved by an exception from the mail server. What the caller gets back is
// the truth about the send — `attempted` separates "the provider refused it" from "nobody was asked",
// which are the two different things a screen and a register must be able to tell apart.
async function sendFiledStatement({ record, pdf, member, settings, automatic = false }) {
  if (!record) return { sent: false, attempted: false, status: 'not_sent', to: '', error: 'No statement to send' };

  const refusal = statementSendRefusal(member);
  if (refusal) {
    await markStatementEmail(record, { status: 'not_sent', error: refusal });
    return { sent: false, attempted: false, status: 'not_sent', to: '', error: refusal };
  }

  const address = cleanEmail(member.email);
  const chamaName = (settings && settings.chamaName) || undefined;
  const { subject, html, text } = buildStatementEmail({
    chamaName,
    member,
    periodLabel: record.periodLabel,
  });

  try {
    await sendMail({
      to: address,
      subject,
      html,
      text,
      attachments: [{ filename: record.fileName, content: pdf, contentType: 'application/pdf' }],
    });
  } catch (err) {
    const error = describeMailError(err);
    await markStatementEmail(record, { status: 'failed', error, to: address });
    return { sent: false, attempted: true, status: 'failed', to: address, error };
  }

  await markStatementEmail(record, { status: 'sent', to: address });
  await logAudit({
    action: 'create',
    entityType: 'Notification',
    entityId: member._id,
    performedBy: (record.issuedBy && record.issuedBy._id) || record.issuedBy || null,
    after: {
      channel: 'email',
      // A statement issued with a payment is not the office pressing "send": it is kept apart from
      // the hand-sent ones so the three-a-day guard on POST /:id/statement/email cannot be used up
      // by the payments a member made.
      kind: automatic ? 'statement_auto' : 'statement',
      to: address,
      subject,
      period: record.periodLabel,
      statement: String(record._id),
      automatic: Boolean(automatic),
    },
  });

  return { sent: true, attempted: true, status: 'sent', to: address, error: '' };
}

// Issue and send in one call, for the callers that want both and treat a send that did not happen
// as a fact to report rather than an error to raise.
async function issueAndSendStatement({ member, period = null, issuedBy = null, note = '', automatic = false }) {
  const issued = await issueFiledStatement({ member, period, issuedBy, note });
  const delivery = await sendFiledStatement({
    record: issued.record,
    pdf: issued.pdf,
    member,
    settings: issued.settings,
    automatic,
  });
  return { ...issued, delivery };
}

module.exports = {
  buildMemberStatement,
  issueFiledStatement,
  statementSendRefusal,
  sendFiledStatement,
  issueAndSendStatement,
};
