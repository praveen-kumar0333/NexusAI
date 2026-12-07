import { Router } from 'express';
import multer from 'multer';
import {
  listDocuments,
  uploadDocument,
  getDocument,
  getDocumentVectors,
  getRagStats,
  deleteDocument,
  reindexDocument,
  queryDocuments,
} from '../controllers/documentController.ts';
import { authenticateToken } from '../middleware/auth.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB max
  },
});

const router = Router();

router.use(authenticateToken as any);

router.get('/', listDocuments as any);
router.get('/stats', getRagStats as any);
router.post('/upload', upload.single('file'), uploadDocument as any);
router.post('/query', queryDocuments as any);
router.get('/:id', getDocument as any);
router.get('/:id/vectors', getDocumentVectors as any);
router.post('/:id/reindex', reindexDocument as any);
router.delete('/:id', deleteDocument as any);

export default router;
