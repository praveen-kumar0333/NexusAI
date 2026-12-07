import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.ts';
import { verifyWorkspaceAccess } from '../middleware/workspaceAccess.ts';
import { DocumentModel } from '../models/Document.ts';
import { WorkflowModel } from '../models/Workflow.ts';
import { ActivityModel } from '../models/Activity.ts';
import { redactSensitive } from '../middleware/errorHandler.ts';
import { aiServiceProxy } from '../services/aiServiceProxy.ts';
import { startWorkflowExecution } from '../services/workflowEngine.ts';

const UPLOADS_ROOT = path.resolve(process.cwd(), '.uploads');

function getSafeDocumentPath(workspaceId: string, docId: string, filename: string): string {
  const safeWsId = path.basename(workspaceId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeDocId = path.basename(docId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const dir = path.resolve(UPLOADS_ROOT, safeWsId);
  if (!dir.startsWith(UPLOADS_ROOT + path.sep)) {
    throw new Error('Invalid document workspace storage directory.');
  }
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const resolved = path.resolve(dir, `${safeDocId}_${cleanName}`);
  if (!resolved.startsWith(dir + path.sep)) {
    throw new Error('Invalid document storage path.');
  }
  return resolved;
}

export async function listDocuments(req: AuthenticatedRequest, res: Response) {
  try {
    const workspaceId = (req.query.workspaceId as string) || req.user?.activeWorkspaceId || '';
    const access = await verifyWorkspaceAccess(workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const docs = await DocumentModel.find({ workspaceId }).sort({ createdAt: -1 });

    const formatted = docs.map((d) => ({
      id: d._id.toString(),
      workspaceId: d.workspaceId,
      title: d.title,
      originalFilename: d.originalFilename,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      status: d.status,
      indexingStatus: d.indexingStatus || (d.status === 'indexed' ? 'indexed' : 'uploaded'),
      chunkCount: d.chunkCount || 0,
      embeddingModel: d.embeddingModel || undefined,
      indexedAt: d.indexedAt || undefined,
      processingError: d.processingError,
      pageCount: d.pageCount || 1,
      wordCount: d.wordCount || 0,
      characterCount: d.characterCount || 0,
      rawTextPreview: d.rawTextPreview,
      summary: d.summary,
      uploadedBy: d.uploadedBy,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
    }));

    return res.json({
      success: true,
      data: formatted,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function uploadDocument(req: AuthenticatedRequest, res: Response) {
  try {
    const targetWorkspaceId = req.body.workspaceId || req.user?.activeWorkspaceId || '';
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';

    const access = await verifyWorkspaceAccess(targetWorkspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    // Support both multipart file upload (req.file) and JSON text/base64 payload
    let fileBuffer: Buffer | null = null;
    let filename = '';
    let mimeType = '';
    let sizeBytes = 0;
    let title = req.body.title || '';

    if (req.file) {
      fileBuffer = req.file.buffer;
      filename = req.file.originalname;
      mimeType = req.file.mimetype;
      sizeBytes = req.file.size;
      if (!title) {
        title = filename.replace(/\.[^/.]+$/, '');
      }
    } else if (req.body.content !== undefined || req.body.contentBase64 !== undefined) {
      if (req.body.contentBase64) {
        fileBuffer = Buffer.from(req.body.contentBase64, 'base64');
      } else {
        fileBuffer = Buffer.from(String(req.body.content || ''), 'utf-8');
      }
      filename = req.body.originalFilename || `${(title || 'Document').replace(/\s+/g, '_')}.txt`;
      mimeType = req.body.mimeType || (filename.endsWith('.pdf') ? 'application/pdf' : 'text/plain');
      sizeBytes = req.body.sizeBytes || fileBuffer.length;
      if (!title) {
        title = req.body.title || filename;
      }
    } else {
      return res.status(400).json({
        success: false,
        error: { message: 'No document file or content was provided for upload.' },
      });
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      return res.status(400).json({
        success: false,
        error: { code: 'EMPTY_DOCUMENT', message: 'Document is empty (0 bytes).' },
      });
    }

    const lowerName = filename.toLowerCase();
    const isPdf = lowerName.endsWith('.pdf') || mimeType === 'application/pdf';
    const isTxt =
      lowerName.endsWith('.txt') ||
      lowerName.endsWith('.md') ||
      lowerName.endsWith('.csv') ||
      mimeType.startsWith('text/');

    if (!isPdf && !isTxt) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'UNSUPPORTED_FORMAT',
          message: 'Only PDF (.pdf) and Plain Text (.txt, .md) formats are supported.',
        },
      });
    }

    // Check empty text content before indexing
    if (isTxt && fileBuffer.toString('utf-8').trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: { code: 'EMPTY_DOCUMENT', message: 'Text document contains no readable text.' },
      });
    }

    // 1. Initial Document Record in MongoDB
    const preview = isTxt ? fileBuffer.toString('utf-8').slice(0, 300) : 'PDF Document Binary';

    const newDoc = await DocumentModel.create({
      workspaceId: targetWorkspaceId,
      title: title.trim() || filename,
      originalFilename: filename,
      mimeType,
      sizeBytes,
      status: 'processing',
      indexingStatus: 'processing',
      chunkCount: 0,
      rawTextPreview: preview,
      summary: `Document uploaded, processing RAG indexing.`,
      uploadedBy: userId,
    });

    const docId = newDoc._id.toString();

    // Persist file safely on disk so re-indexing has full original bytes & delete cleans it up
    const storagePath = getSafeDocumentPath(targetWorkspaceId, docId, filename);
    fs.writeFileSync(storagePath, fileBuffer);
    newDoc.storagePath = storagePath;
    await newDoc.save();

    // 2. Dispatch to Python FastAPI RAG Pipeline
    const ingestRes = await aiServiceProxy.ingestDocument({
      documentId: docId,
      workspaceId: targetWorkspaceId,
      filename,
      contentBase64: fileBuffer.toString('base64'),
      mimeType,
      chunkSize: 1000,
      chunkOverlap: 150,
    });

    if (ingestRes.success && ingestRes.result) {
      const result = ingestRes.result;
      newDoc.status = 'indexed';
      newDoc.indexingStatus = 'indexed';
      newDoc.chunkCount = result.total_chunks || 1;
      newDoc.embeddingModel = result.embedding_model;
      newDoc.indexedAt = new Date();
      newDoc.pageCount = result.page_count || 1;
      newDoc.wordCount = result.word_count || 0;
      newDoc.characterCount = result.character_count || 0;
      newDoc.processingError = undefined;
      newDoc.summary = `Indexed ${result.total_chunks} chunks using ${result.embedding_model}.`;
      await newDoc.save();

      // Log in MongoDB Activity ledger
      await ActivityModel.create({
        workspaceId: targetWorkspaceId,
        userId,
        userName,
        actionType: 'document_uploaded',
        entityType: 'document',
        entityId: docId,
        entityTitle: newDoc.title,
        description: `Uploaded and indexed "${newDoc.title}" (${result.total_chunks} chunks)`,
      });

      // Dispatch any active workflows configured with triggerType: 'document_uploaded'
      const triggeredWorkflowExecutions: Array<{ workflowId: string; workflowName: string; executionId: string }> = [];
      try {
        const activeDocWorkflows = await WorkflowModel.find({
          workspaceId: targetWorkspaceId,
          triggerType: 'document_uploaded',
          status: 'active',
        });
        for (const wf of activeDocWorkflows) {
          const filter = wf.triggerConfig?.documentFilter;
          if (filter?.mimeTypes && filter.mimeTypes.length > 0 && !filter.mimeTypes.includes(mimeType)) {
            continue;
          }
          if (
            filter?.filenameContains &&
            filter.filenameContains.trim() &&
            !filename.toLowerCase().includes(filter.filenameContains.trim().toLowerCase())
          ) {
            continue;
          }
          const execRec = await startWorkflowExecution({
            workflow: wf,
            userId,
            userName,
            triggeredBy: 'document_uploaded',
            triggerContext: {
              documentId: docId,
              documentTitle: newDoc.title,
              filename,
              mimeType,
              query: `${newDoc.title} ${filename}`,
              reportTitle: `${wf.name}: ${newDoc.title}`,
            },
          });
          triggeredWorkflowExecutions.push({
            workflowId: wf._id.toString(),
            workflowName: wf.name,
            executionId: execRec.executionId,
          });
        }
      } catch (triggerErr: any) {
        console.warn('[DocumentTrigger] Non-fatal trigger dispatch error:', triggerErr.message);
      }

      return res.status(201).json({
        success: true,
        data: {
          id: docId,
          workspaceId: newDoc.workspaceId,
          title: newDoc.title,
          originalFilename: newDoc.originalFilename,
          mimeType: newDoc.mimeType,
          sizeBytes: newDoc.sizeBytes,
          status: newDoc.status,
          indexingStatus: newDoc.indexingStatus,
          chunkCount: newDoc.chunkCount,
          embeddingModel: newDoc.embeddingModel,
          indexedAt: newDoc.indexedAt,
          pageCount: newDoc.pageCount,
          wordCount: newDoc.wordCount,
          characterCount: newDoc.characterCount,
          rawTextPreview: newDoc.rawTextPreview,
          summary: newDoc.summary,
          uploadedBy: newDoc.uploadedBy,
          createdAt: newDoc.createdAt,
          triggeredWorkflowExecutions,
        },
      });
    } else {
      // Record failure state in MongoDB — keep file on disk for safe retry
      const errorMsg = ingestRes.error || 'Vector embedding generation failed.';
      newDoc.status = 'error';
      newDoc.indexingStatus = 'failed';
      newDoc.processingError = errorMsg;
      newDoc.summary = `Indexing failed: ${errorMsg}`;
      await newDoc.save();

      return res.status(400).json({
        success: false,
        error: {
          code: 'INDEXING_FAILED',
          message: errorMsg,
        },
        documentId: docId,
      });
    }
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getDocument(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Document not found.' } });
    }

    const doc = await DocumentModel.findById(id);
    if (!doc) {
      return res.status(404).json({ success: false, error: { message: 'Document not found in MongoDB.' } });
    }

    const access = await verifyWorkspaceAccess(doc.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    return res.json({
      success: true,
      data: {
        id: doc._id.toString(),
        workspaceId: doc.workspaceId,
        title: doc.title,
        originalFilename: doc.originalFilename,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        status: doc.status,
        indexingStatus: doc.indexingStatus || (doc.status === 'indexed' ? 'indexed' : 'uploaded'),
        chunkCount: doc.chunkCount,
        embeddingModel: doc.embeddingModel,
        indexedAt: doc.indexedAt,
        processingError: doc.processingError,
        pageCount: doc.pageCount,
        wordCount: doc.wordCount,
        characterCount: doc.characterCount,
        rawTextPreview: doc.rawTextPreview,
        summary: doc.summary,
        uploadedBy: doc.uploadedBy,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getDocumentVectors(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Document not found.' } });
    }

    const doc = await DocumentModel.findById(id);
    if (!doc) {
      return res.status(404).json({ success: false, error: { message: 'Document not found.' } });
    }

    const access = await verifyWorkspaceAccess(doc.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const vectorInfo = await aiServiceProxy.inspectDocumentVectors(doc.workspaceId, doc._id.toString());
    return res.json({
      success: true,
      data: vectorInfo || { document_id: doc._id.toString(), chunk_count: 0, embedding_dimensions: 0 },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getRagStats(req: AuthenticatedRequest, res: Response) {
  try {
    const workspaceId = (req.query.workspaceId as string) || req.user?.activeWorkspaceId || '';
    const access = await verifyWorkspaceAccess(workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const stats = await aiServiceProxy.getWorkspaceVectorStats(workspaceId);
    return res.json({
      success: true,
      data: stats || { workspace_id: workspaceId, total_chunks: 0, status: 'unavailable' },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function deleteDocument(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Document not found.' } });
    }

    const doc = await DocumentModel.findById(id);
    if (!doc) {
      return res.status(404).json({ success: false, error: { message: 'Document not found in MongoDB.' } });
    }

    const access = await verifyWorkspaceAccess(doc.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    // 1. Delete vector embeddings from ChromaDB
    await aiServiceProxy.deleteDocumentVectors(doc.workspaceId, doc._id.toString());

    // 2. Delete stored file from disk if present
    if (doc.storagePath && fs.existsSync(doc.storagePath)) {
      try {
        fs.unlinkSync(doc.storagePath);
      } catch (fsErr: any) {
        console.warn('⚠️ Could not delete file from disk:', fsErr.message);
      }
    }

    // 3. Delete document record from MongoDB
    await DocumentModel.findByIdAndDelete(id);

    // 4. Log activity
    await ActivityModel.create({
      workspaceId: doc.workspaceId,
      userId: req.user?.id || 'system',
      userName: req.user?.name || 'User',
      actionType: 'workspace_updated',
      entityType: 'document',
      entityId: doc._id.toString(),
      entityTitle: doc.title,
      description: `Deleted document "${doc.title}" and purged vectors from ChromaDB`,
    });

    return res.json({
      success: true,
      data: { id: doc._id.toString(), title: doc.title },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function reindexDocument(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Document not found.' } });
    }

    const doc = await DocumentModel.findById(id);
    if (!doc) {
      return res.status(404).json({ success: false, error: { message: 'Document not found in MongoDB.' } });
    }

    const access = await verifyWorkspaceAccess(doc.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    doc.indexingStatus = 'processing';
    doc.status = 'processing';
    doc.processingError = undefined;
    await doc.save();

    let ingestPayload: any = {
      documentId: doc._id.toString(),
      workspaceId: doc.workspaceId,
      filename: doc.originalFilename,
      mimeType: doc.mimeType,
      chunkSize: 1000,
      chunkOverlap: 150,
    };

    if (doc.storagePath && fs.existsSync(doc.storagePath)) {
      const fileBuffer = fs.readFileSync(doc.storagePath);
      ingestPayload.contentBase64 = fileBuffer.toString('base64');
    } else if (req.body?.content) {
      ingestPayload.contentText = req.body.content;
    } else if (doc.rawTextPreview && doc.rawTextPreview !== 'PDF Document Binary') {
      ingestPayload.contentText = doc.rawTextPreview;
    } else {
      doc.status = 'error';
      doc.indexingStatus = 'failed';
      doc.processingError = 'Original file source is no longer available for re-indexing.';
      await doc.save();
      return res.status(400).json({
        success: false,
        error: { message: doc.processingError },
      });
    }

    const ingestRes = await aiServiceProxy.ingestDocument(ingestPayload);

    if (ingestRes.success && ingestRes.result) {
      doc.status = 'indexed';
      doc.indexingStatus = 'indexed';
      doc.chunkCount = ingestRes.result.total_chunks || 1;
      doc.embeddingModel = ingestRes.result.embedding_model;
      doc.indexedAt = new Date();
      doc.pageCount = ingestRes.result.page_count || doc.pageCount || 1;
      doc.wordCount = ingestRes.result.word_count || doc.wordCount || 0;
      doc.characterCount = ingestRes.result.character_count || doc.characterCount || 0;
      doc.processingError = undefined;
      doc.summary = `Indexed ${doc.chunkCount} chunks using ${doc.embeddingModel}.`;
      await doc.save();

      return res.json({
        success: true,
        data: {
          id: doc._id.toString(),
          indexingStatus: doc.indexingStatus,
          chunkCount: doc.chunkCount,
          embeddingModel: doc.embeddingModel,
          indexedAt: doc.indexedAt,
        },
      });
    } else {
      doc.status = 'error';
      doc.indexingStatus = 'failed';
      doc.processingError = ingestRes.error || 'Re-indexing failed';
      await doc.save();

      return res.status(400).json({
        success: false,
        error: { message: doc.processingError },
      });
    }
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function queryDocuments(req: AuthenticatedRequest, res: Response) {
  try {
    const { workspaceId, query, topK } = req.body;
    const targetWs = workspaceId || req.user?.activeWorkspaceId || '';

    const access = await verifyWorkspaceAccess(targetWs, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    if (!query || !String(query).trim()) {
      return res.status(400).json({ success: false, error: { message: 'query is required.' } });
    }

    const searchRes = await aiServiceProxy.queryKnowledgeBase({
      workspaceId: targetWs,
      query,
      topK: topK || 4,
    });

    if (searchRes.success) {
      return res.json({
        success: true,
        data: searchRes.results,
      });
    } else {
      return res.status(500).json({
        success: false,
        error: { message: searchRes.error || 'Vector query failed.' },
      });
    }
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}
