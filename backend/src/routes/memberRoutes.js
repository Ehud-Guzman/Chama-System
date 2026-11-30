const router = require('express').Router();
const {
  listMembers,
  getMember,
  createMember,
  updateMember,
  deleteMember,
  resignMember,
  importMembers,
  importTemplate,
  exportMembers,
  attendanceRegister,
  memberStatement,
  memberStatementExcel,
  emailMemberStatement,
} = require('../controllers/memberController');
const { requireAuth, requireRole } = require('../middleware/auth');

router.use(requireAuth);

// Bare member list (name/phone) — admin, treasurer, and disciplinary can list
router.get('/', requireRole('super_admin', 'admin', 'treasurer', 'disciplinary'), listMembers);

router.use(requireRole('super_admin', 'admin', 'treasurer'));
router.get('/export', exportMembers);
// The meeting sheet: active members only, with a box to tick. Same three roles as the register,
// because it carries the ID numbers the office already holds on paper.
router.get('/attendance-register', attendanceRegister);
router.get('/import-template', importTemplate);
router.get('/:id', getMember);
router.get('/:id/statement/excel', memberStatementExcel);
router.get('/:id/statement', memberStatement);
router.post('/:id/statement/email', emailMemberStatement);

router.post('/', createMember);
router.post('/import', importMembers);
router.patch('/:id', updateMember);
router.delete('/:id', deleteMember);
router.post('/:id/resign', resignMember);

module.exports = router;
