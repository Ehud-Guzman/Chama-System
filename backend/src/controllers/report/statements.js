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
const { resolvePeriod } = require('../../utils/statementPeriod');
const { documentBytes } = require('../../utils/documentBytes');
const {
  MAX_BATCH,
  BATCH_STATUS,
  emailOutcome,
  batchTotals,
  batchSentence,
  readBatchIds,
} = require('../../utils/statementBatch');
// Issuing and sending, the same code the member's page and a logged payment use.
const { issueAndSendStatement } = require('../member/statementIssue');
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
    // `record.data` on a lean read is BSON Binary, which has no `length` — hence the one door every
    // stored document's bytes go through (utils/documentBytes). Without it the header went out as
    // `Content-Length: undefined` and the browser was told a PDF of unknown size.
    const bytes = documentBytes(record && record.data);
    if (!record || !bytes) {
      return res.status(404).json({ message: 'That statement is no longer in the register' });
    }

    res.setHeader('Content-Type', record.mimeType || 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${record.fileName || 'statement.pdf'}"`);
    res.setHeader('Content-Length', bytes.length);
    return res.send(bytes);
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

// GET /api/reports/statements/recipients?year=&quarter=&from=&to=&range= — ADMIN, TREASURER.
//
// Who a batch would go to, and who it could not reach: the screen needs both before it presses
// anything, because "send to everybody" that quietly sends to twenty of thirty is a sentence the
// office would only discover from the members who did not get one.
//
// Every active member is listed, mailable or not. `mailed: false` with a `reason` is how the office
// learns that nine members have no address on their record — the fix is on their record, not here.
async function statementRecipients(req, res, next) {
  try {
    const period = resolvePeriod(req.query, { now: Date.now() });
    if (period && period.error) return res.status(400).json({ message: period.error });

    const members = await Member.find({ active: true })
      .select('name regNumber email emailNotifications')
      .sort({ name: 1 })
      .lean();

    const rows = members.map((member) => {
      const refusal = statementEmailRefusal(member);
      return {
        id: String(member._id),
        name: member.name || '',
        regNumber: member.regNumber || '',
        email: cleanEmail(member.email) || '',
        mailed: !refusal,
        reason: refusal || '',
      };
    });
    const mailable = rows.filter((row) => row.mailed).length;

    res.json({
      members: rows,
      total: rows.length,
      mailable,
      filedOnly: rows.length - mailable,
      // The period as the server resolved it, which is what the statements will actually cover.
      period: period ? { label: period.label, from: period.fromDate, to: period.toDate, note: period.note } : null,
      limit: MAX_BATCH,
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/reports/statements/bulk — ADMIN, TREASURER.
//
// Body: { memberIds?: string[], note?: string, period?: { year, quarter, month, from, to, range } }
//
// Issues one statement per member and emails it, all from the same code a member's own page uses, so
// a batch cannot produce a different document from the one the office downloads by hand. Members are
// named one by one (`memberIds`) or, when none are named, taken to be everybody active — capped at
// MAX_BATCH so no single request runs past the browser's patience.
//
// A member that fails is reported and the batch carries on: one broken ledger must not stop the
// other twenty-nine members from getting their statement.
async function bulkIssueStatements(req, res, next) {
  try {
    const body = req.body || {};
    const period = resolvePeriod(body.period || {}, { now: Date.now() });
    if (period && period.error) return res.status(400).json({ message: period.error });

    let ids;
    if (Array.isArray(body.memberIds) && body.memberIds.length > 0) {
      const read = readBatchIds(body.memberIds);
      if (read.error) return res.status(400).json({ message: read.error });
      ids = read.ids;
    } else {
      const everyone = await Member.find({ active: true }).select('_id').sort({ name: 1 }).lean();
      if (everyone.length === 0) {
        return res.status(400).json({ message: 'There are no active members to send a statement to' });
      }
      const read = readBatchIds(everyone.map((member) => String(member._id)));
      if (read.error) {
        return res.status(400).json({ message: read.error, remaining: everyone.length, limit: MAX_BATCH });
      }
      ids = read.ids;
    }

    const note = String(body.note || '').trim() || 'Issued from Reports for a whole period';
    const results = [];

    for (const id of ids) {
      const member = await Member.findById(id).lean();
      if (!member) {
        results.push({ id, name: '', status: BATCH_STATUS.FAILED, error: 'That member is no longer on the register' });
        continue;
      }
      try {
        const { record, delivery } = await issueAndSendStatement({
          member,
          period,
          issuedBy: req.user,
          note,
        });
        results.push({
          id,
          name: member.name || '',
          regNumber: member.regNumber || '',
          status: emailOutcome(delivery),
          statement: statementSummary(record.toObject ? record.toObject() : record),
          email: delivery,
        });
      } catch (err) {
        // No document: the one outcome the office has to do again.
        results.push({ id, name: member.name || '', regNumber: member.regNumber || '', status: BATCH_STATUS.FAILED, error: err.message });
      }
    }

    const totals = batchTotals(results);
    res.json({
      results,
      totals,
      sentence: batchSentence(totals),
      period: period ? { label: period.label, from: period.fromDate, to: period.toDate, note: period.note } : null,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  issuedStatements,
  downloadIssuedStatement,
  resendIssuedStatement,
  statementRecipients,
  bulkIssueStatements,
  LIST_LIMIT,
  MAX_LIMIT,
};
