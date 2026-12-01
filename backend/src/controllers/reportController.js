// The reports controller.
//
// The handlers live in controllers/report/, one file per report:
//
//   performance    how each member is doing against the cycle, and its export
//   summary        the dashboard summary and this week's collection
//   monthly        the month-by-month report and its export
//   contributions  the contribution export, the weekly report and the trend line
//   member         one member's report and his monthly history
//   fines          the fines report and its export
//   print          the printable meeting report
//   statements     the statements actually issued, kept as PDFs, and the batch that sends one to
//                  everybody for a period
//   receipts       the numbered receipts every payment leaves behind, kept as PDFs
//
// This file only gathers them, so every route and test that requires it keeps working.

const { summary } = require('./report/summary');
const { exportContributions, weekly, exportWeekly, trend } = require('./report/contributions');
const { performance, exportPerformance } = require('./report/performance');
const { monthly, exportMonthly } = require('./report/monthly');
const { finesReport, exportFinesReport } = require('./report/fines');
const { printReport } = require('./report/print');
const { memberReport } = require('./report/member');
const {
  issuedStatements,
  downloadIssuedStatement,
  resendIssuedStatement,
  statementRecipients,
  bulkIssueStatements,
} = require('./report/statements');
// The numbered receipts every payment leaves behind, and the same two questions about them: which
// one is this, and what did it actually say?
const { issuedReceipts, downloadIssuedReceipt } = require('./report/receipts');

module.exports = {
  summary,
  exportContributions,
  performance,
  exportPerformance,
  monthly,
  exportMonthly,
  weekly,
  exportWeekly,
  trend,
  finesReport,
  exportFinesReport,
  printReport,
  memberReport,
  issuedStatements,
  downloadIssuedStatement,
  resendIssuedStatement,
  statementRecipients,
  bulkIssueStatements,
  issuedReceipts,
  downloadIssuedReceipt,
};
