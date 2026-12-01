const IssuedStatement = require('../models/IssuedStatement');
const { logAudit } = require('./auditLogger');
const { cleanEmail, isValidEmail } = require('./mailer');

// The register of statements the office has issued: what was made, who it was for, and how the
// email went.
//
// One module rather than the same four fields written out in the issue endpoint, the list, the
// download and the resend — because the list row, the file name and the period heading are what
// let the office match a paper in a member's hand to a row in Reports, and three copies of that
// mapping is two chances for them to disagree.

const WHOLE_BOOK = 'Everything to date';

// What the statement covers, in the words the list and the email both use.
// `period` is what utils/statementPeriod resolved: null for the whole book.
function statementPeriodLabel(period) {
  if (!period) return WHOLE_BOOK;
  return String(period.label || '').trim() || WHOLE_BOOK;
}

// `statement-E-1.pdf`. The member's own download, the attachment he was emailed and the copy
// kept here all carry this name, so three files with one statement in them cannot be mistaken
// for three statements.
function statementFileName(member) {
  const source = (member && (member.regNumber || member.name)) || 'member';
  const slug = String(source).replace(/[^a-z0-9]+/gi, '-');
  return `statement-${slug}.pdf`;
}

// A row of the register, as the API hands it over: everything the screen shows, and nothing that
// would make the answer megabytes wide (the PDF itself is a separate request).
function statementSummary(doc) {
  if (!doc) return null;
  const email = doc.email || {};
  return {
    id: String(doc._id),
    memberId: doc.member ? String(doc.member) : null,
    memberName: doc.memberName || '',
    regNumber: doc.regNumber || '',
    periodLabel: doc.periodLabel || WHOLE_BOOK,
    periodFrom: doc.periodFrom || null,
    periodTo: doc.periodTo || null,
    fileName: doc.fileName || '',
    size: Number(doc.size) || 0,
    issuedAt: doc.createdAt || null,
    issuedBy: doc.issuedBy ? String(doc.issuedBy) : null,
    issuedByName: doc.issuedByName || '',
    note: doc.note || '',
    email: {
      to: email.to || '',
      status: email.status || 'not_sent',
      error: email.error || '',
      attempts: Number(email.attempts) || 0,
      lastAttemptAt: email.lastAttemptAt || null,
    },
    downloadUrl: `/api/reports/statements/${doc._id}/pdf`,
  };
}

// The filter behind the Reports list: everything, one member's statements, or a search over the
// name and register number the statement was filed under.
//
// The search is escaped rather than passed through: a register number such as `E/1` is a regular
// expression with a slash in it, and a member called `A. Ochieng` would otherwise match far more
// than himself.
function issuedStatementFilter({ memberId = null, q = '' } = {}) {
  const filter = {};
  if (memberId) filter.member = memberId;
  const term = String(q || '').trim();
  if (term) {
    const safe = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(safe, 'i');
    filter.$or = [{ memberName: rx }, { regNumber: rx }, { periodLabel: rx }];
  }
  return filter;
}

// Why this member cannot be emailed a statement, or null when he can. The same two sentences
// controllers/member/statements has always answered with, kept here so the register's "Email it"
// button cannot drift into saying something different about the same member.
function statementEmailRefusal(member) {
  if (!member) return 'Member not found';
  const address = cleanEmail(member.email);
  if (!address || !isValidEmail(address)) {
    return `There is no usable email address on ${member.name}'s record. Add one (Edit), then send it.`;
  }
  if (member.emailNotifications === false) {
    return `${member.name} has switched email off, so the statement was not sent. He can still download it from his passbook.`;
  }
  return null;
}

// Files one statement. Called before the email is attempted, so that a provider refusing the
// message still leaves the office with the document — the whole point of the register.
async function recordIssuedStatement({ member, period, pdf, fileName, issuedBy = null, note = '' }) {
  const record = await IssuedStatement.create({
    member: member._id,
    memberName: member.name || 'Member',
    regNumber: member.regNumber || '',
    periodLabel: statementPeriodLabel(period),
    periodFrom: period ? new Date(period.from) : null,
    periodTo: period ? new Date(period.to) : null,
    fileName: fileName || statementFileName(member),
    mimeType: 'application/pdf',
    size: pdf.length,
    data: pdf,
    issuedBy: issuedBy ? issuedBy._id : null,
    issuedByName: (issuedBy && (issuedBy.name || issuedBy.email)) || '',
    note: note || '',
  });

  // The trail records the issue, not the bytes: who issued what, to whom, for which period.
  await logAudit({
    action: 'create',
    entityType: 'IssuedStatement',
    entityId: record._id,
    performedBy: issuedBy ? issuedBy._id : null,
    after: statementSummary(record.toObject ? record.toObject() : record),
  });

  return record;
}

// What happened when the statement was emailed: `sent`, `failed` (the provider was asked and
// refused) or `not_sent` (nobody to ask — no address, emails off, or no mail set up).
async function markStatementEmail(record, { status, error = '', to = '' } = {}) {
  if (!record) return null;
  const allowed = ['sent', 'failed', 'not_sent'];
  record.email = {
    to: to || (record.email && record.email.to) || '',
    status: allowed.includes(status) ? status : 'not_sent',
    error: String(error || '').slice(0, 500),
    attempts: (Number(record.email && record.email.attempts) || 0) + (status === 'not_sent' ? 0 : 1),
    lastAttemptAt: status === 'not_sent' ? (record.email && record.email.lastAttemptAt) || null : new Date(),
  };
  await record.save();
  return record;
}

module.exports = {
  WHOLE_BOOK,
  statementPeriodLabel,
  statementFileName,
  statementSummary,
  issuedStatementFilter,
  statementEmailRefusal,
  recordIssuedStatement,
  markStatementEmail,
};
