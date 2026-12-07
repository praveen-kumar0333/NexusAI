import { Router } from 'express';
import {
  listReports,
  generateReport,
  getReport,
  deleteReport,
  exportReport,
} from '../controllers/reportController.ts';
import { authenticateToken } from '../middleware/auth.ts';

const router = Router();

router.use(authenticateToken as any);
router.get('/', listReports as any);
router.post('/generate', generateReport as any);
router.get('/:id/export', exportReport as any);
router.get('/:id', getReport as any);
router.delete('/:id', deleteReport as any);

export default router;
