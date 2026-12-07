import { Router } from 'express';
import { getProfile, updateProfile } from '../controllers/userController.ts';
import { authenticateToken } from '../middleware/auth.ts';

const router = Router();

router.use(authenticateToken as any);
router.get('/profile', getProfile as any);
router.put('/profile', updateProfile as any);

export default router;
