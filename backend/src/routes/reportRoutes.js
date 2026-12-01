const router = require('express').Router();
const {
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
} = require('../controllers/reportController');
const { requireAuth, requireRole } = require('../middleware/auth');
router.use(requireAuth, requireRole('super_admin', 'admin', 'treasurer', 'secretary'));

router.get('/summary', summary);
router.get('/export', exportContributions);
router.get('/performance', performance);
router.get('/performance/export', exportPerformance);
router.get('/monthly', monthly);
router.get('/monthly/export', exportMonthly);
router.get('/weekly', weekly);
router.get('/weekly/export', exportWeekly);
// The last N weeks, oldest first, for the trend chart the summary opens with.
router.get('/trend', trend);
// The group's fines: totals, by type, by member and by month.
router.get('/fines', finesReport);
router.get('/fines/export', exportFinesReport);
// The meeting report: the sections ticked, as one PDF with their totals.
router.get('/print', printReport);
// One member's own figures — the chart a row in the performance list opens.
// Served from here rather than /api/members/:id so a secretary, who may read the
// reports but not the member records, can open the same chart.
router.get('/member/:id', memberReport);

// The statements the office has issued. Read and re-sent by the roles that keep the register, not
// by the whole of reports: a statement is one member's money, and the member-route guards already
// draw that line (a secretary may read the group's figures, not one member's record).
const mayReadStatements = requireRole('super_admin', 'admin', 'treasurer');
router.get('/statements', mayReadStatements, issuedStatements);
// Who a statement could be sent to, and who it could not — read before a batch is pressed, so
// "everybody" is never quietly twenty out of thirty.
router.get('/statements/recipients', mayReadStatements, statementRecipients);
// Issue and send a statement for a whole period to many members in one press.
router.post('/statements/bulk', mayReadStatements, bulkIssueStatements);
router.get('/statements/:id/pdf', mayReadStatements, downloadIssuedStatement);
router.post('/statements/:id/email', mayReadStatements, resendIssuedStatement);

// The numbered receipts every payment is acknowledged with, filed as they were issued.
router.get('/receipts', mayReadStatements, issuedReceipts);
router.get('/receipts/:id/pdf', mayReadStatements, downloadIssuedReceipt);

module.exports = router;
