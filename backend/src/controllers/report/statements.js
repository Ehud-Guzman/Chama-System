// The reports controller, part: statements. controllers/reportController.js is the index the routes use.

const IssuedStatement = require('../../models/IssuedStatement');
const Member = require('../../models/Member');
const {
  statementSummary,
  issuedStatementFilter,
  statementEmailRefusal,
  markStatementEmail,
} = require('../../utils/statementRegister');
const { getOrCreateSettings } = require('../../utils/settings');
const {
  assertMailConfigured,
  cleanEmail,
  buildStatementEmail,
  describeMailError,
  sendMail,
  mailFailure,
} = require('../../utils/mailer');
const { logAudit } = require('../../utils/auditLogger');

// The statements the office has issued — the register behind Reports → Statements.
//
// Three things a statement in a member's hand needs from this screen: that it can be found (the
// list, searchable by the name or register number printed on it), that it can be read again
// exactly as it was issued (the download, which streams the stored bytes rather than re-drawing
// today's ledger), and that it can be sent again if the first email never arrived (the resend,
// which reuses the same document).

const LIST_LIMIT = 100;
const MAX_LIMIT = 500;

// GET /api/reports/statements?memberId=&q=&limit= — ADMIN, TREASURER.
async function issuedStatements(req, res, next) {
  try {
    const requested = Number(req.query.limit);
    const limit = Number.isFinite(requested) && requested > 0 ? Math.min(requested, MAX_LIMIT) : LIST_LIMIT;
    const filter = issuedStatementFilter({ memberId: req.query.memberId, q: req.query.q });

    // Two queries rather than one: `total` is how many statements match, which is what the screen
    // says when it shows only the newest hundred. Without it, "100" reads as "that is all there
    // has ever been".
    const [rows, total] = await Promise.all([
      IssuedStatement.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      IssuedStatement.countDocuments(filter),
    ]);

    res.json({ statements: rows.map(statementSummary), total, limit });
  } catch (err) {
    next(err);
  }
}

// GET /api/reports/statements/:id/pdf — ADMIN, TREASURER.
//
// The stored bytes, not a fresh render. The member may be holding the email this was attached to,
// and a statement re-drawn today would show today's figures under yesterday's date.
async function downloadIssuedStatement(req, res, next) {
  try {
    const record = await IssuedStatement.findById(req.params.id).select('+data').lean();
    if (!record || !record.data) {
      return res.status(404).json({ message: 'That statement is no longer in the register' });
    }

    res.setHeader('Content-Type', record.mimeType || 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${record.fileName || 'statement.pdf'}"`);
    res.setHeader('Content-Length', record.data.length);
    return res.send(record.data);
  } catch (err) {
    next(err);
  }
}

// POST /api/reports/statements/:id/email — ADMIN, TREASURER.
//
// Send the same document again, to the address on the member's record as it stands now (an
// address corrected since the statement was issued is the one that should receive it). The
// register's email line is updated, so the list always says what happened last.
async function resendIssuedStatement(req, res, next) {
  try {
    const record = await IssuedStatement.findById(req.params.id).select('+data');
    if (!record || !record.data) {
      return res.status(404).json({ message: 'That statement is no longer in the register' });
    }

    const member = await Member.findById(record.member).lean();
    if (!member) {
      return res.status(404).json({
        message: 'That member is no longer on the register, so there is nobody to email. The statement itself is still here.',
      });
    }

    // The same refusals the member endpoint makes, in the same words and the same order: mail not
    // set up first (a deployment question), then the member's own reason.
    assertMailConfigured();
    const refusal = statementEmailRefusal(member);
    if (refusal) return res.status(400).json({ message: refusal });

    const address = cleanEmail(member.email);
    const settings = await getOrCreateSettings();
    const { subject, html, text } = buildStatementEmail({
      chamaName: settings.chamaName,
      member,
      periodLabel: record.periodLabel,
    });

    try {
      await sendMail({
        to: address,
        subject,
        html,
        text,
        attachments: [{ filename: record.fileName, content: record.data, contentType: 'application/pdf' }],
      });
    } catch (err) {
      await markStatementEmail(record, { status: 'failed', error: describeMailError(err), to: address });
      throw mailFailure(err);
    }
    await markStatementEmail(record, { status: 'sent', to: address });

    await logAudit({
      action: 'create',
      entityType: 'Notification',
      entityId: member._id,
      performedBy: req.user._id,
      after: {
        channel: 'email',
        kind: 'statement',
        to: address,
        subject,
        period: record.periodLabel,
        statement: String(record._id),
        resent: true,
      },
    });

    res.json({ statement: statementSummary(record), to: address });
  } catch (err) {
    next(err);
  }
}

module.exports = { issuedStatements, downloadIssuedStatement, resendIssuedStatement, LIST_LIMIT, MAX_LIMIT };
