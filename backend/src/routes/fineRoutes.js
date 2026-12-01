const router = require('express').Router();
const {
  listFines,
  finesSummary,
  exportFines,
  exportMemberFines,
  createFine,
  settleFine,
  payMemberFines,
  memberFinePosition,
  undoFinePayment,
  paymentsToCheck,
  checkPayments,
  voidFine,
  lateFinePreview,
  runLateFineNow,
} = require('../controllers/fineController');
const { requireAuth, requireRole } = require('../middleware/auth');
const { periodLock } = require('../middleware/periodLock');

router.use(requireAuth);

// The disciplinary officer reads and issues his own category of fines — the
// controller narrows every read of his to disciplinary-category types — and can
// export one member's whole record, or the group's, as a document. Settling and
// voiding stay with the office, and only the office sees financial fines.
router.get('/', requireRole('super_admin', 'admin', 'disciplinary'), listFines);
router.get('/summary', requireRole('super_admin', 'admin', 'disciplinary'), finesSummary);
// The automatic §7.5 late-contribution fine. The list is the job's own working, so an office can see
// who it would catch; running it by hand is the super admin's alone, because it charges money.
// Both are declared before the `/:id` routes below so `/late/...` can never be read as an id.
router.get('/late/preview', requireRole('super_admin', 'admin'), lateFinePreview);
router.post('/late/run', requireRole('super_admin'), runLateFineNow);
router.get('/export', requireRole('super_admin', 'admin', 'disciplinary'), exportFines);
router.get(
  '/member/:memberId/export',
  requireRole('super_admin', 'admin', 'disciplinary'),
  exportMemberFines
);
// A fine is money dated on a day, so closed books hold it like every other money write: a fine back-dated into a
// closed period is refused (the super admin can go through with a written reason).
router.post('/', requireRole('super_admin', 'admin', 'disciplinary'), periodLock('body'), createFine);

// Taking payment, and sorting out the ones recorded before payments said how they were made.
// Every one of these moves money, so every one is the office's alone: a payment can come off a
// member's balance, which the disciplinary officer has no part in.
router.get('/member/:memberId/position', requireRole('super_admin', 'admin'), memberFinePosition);
router.post('/member/:memberId/pay', requireRole('super_admin', 'admin'), periodLock('body'), payMemberFines);
router.get('/payments/to-check', requireRole('super_admin', 'admin'), paymentsToCheck);
router.post('/payments/check', requireRole('super_admin', 'admin'), checkPayments);
router.post('/:id/settle', requireRole('super_admin', 'admin'), periodLock('body'), settleFine);
router.post('/:id/payments/:index/undo', requireRole('super_admin', 'admin'), periodLock('finePayment'), undoFinePayment);
router.delete('/:id', requireRole('super_admin', 'admin'), periodLock('fine'), voidFine);

module.exports = router;
