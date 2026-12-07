import { Router } from 'express';
import {
  listConversations,
  createConversation,
  getConversation,
  deleteConversation,
  listMessages,
  sendMessage,
} from '../controllers/conversationController.ts';
import { authenticateToken } from '../middleware/auth.ts';

const router = Router();

router.use(authenticateToken as any);
router.get('/', listConversations as any);
router.post('/', createConversation as any);
router.get('/:id', getConversation as any);
router.delete('/:id', deleteConversation as any);
router.get('/:id/messages', listMessages as any);
router.post('/:id/messages', sendMessage as any);

export default router;
