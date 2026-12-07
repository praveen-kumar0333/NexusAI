import { Router } from 'express';
import { listApprovals, getApproval, decideApproval } from '../controllers/approvalController.ts';
import { authenticateToken } from '../middleware/auth.ts';

const router = Router();

router.use(authenticateToken as any);
router.get('/', listApprovals as any);
router.get('/:approvalId', getApproval as any);
router.post('/:approvalId/decision', decideApproval as any);

export default router;
