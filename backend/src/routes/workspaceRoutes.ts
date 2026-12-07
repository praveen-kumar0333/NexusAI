import { Router } from 'express';
import {
  listWorkspaces,
  getWorkspace,
  createWorkspace,
  updateWorkspace,
} from '../controllers/workspaceController.ts';
import { authenticateToken } from '../middleware/auth.ts';

const router = Router();

router.use(authenticateToken as any);
router.get('/', listWorkspaces as any);
router.post('/', createWorkspace as any);
router.get('/:id', getWorkspace as any);
router.put('/:id', updateWorkspace as any);

export default router;
