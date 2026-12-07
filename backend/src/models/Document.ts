import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export interface IDocument extends MongooseDoc {
  workspaceId: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  status: 'pending' | 'processing' | 'indexed' | 'error';
  indexingStatus: 'uploaded' | 'processing' | 'embedding' | 'indexed' | 'failed';
  chunkCount: number;
  vectorCollectionId?: string;
  rawTextPreview?: string;
  summary?: string;
  embeddingModel?: string;
  indexedAt?: Date;
  processingError?: string;
  pageCount?: number;
  wordCount?: number;
  characterCount?: number;
  storagePath?: string;
  uploadedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const DocumentSchema = new Schema<IDocument>(
  {
    workspaceId: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    originalFilename: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    status: {
      type: String,
      enum: ['pending', 'processing', 'indexed', 'error'],
      default: 'pending',
    },
    indexingStatus: {
      type: String,
      enum: ['uploaded', 'processing', 'embedding', 'indexed', 'failed'],
      default: 'uploaded',
    },
    chunkCount: { type: Number, default: 0 },
    vectorCollectionId: { type: String },
    rawTextPreview: { type: String },
    summary: { type: String },
    embeddingModel: { type: String },
    indexedAt: { type: Date },
    processingError: { type: String },
    pageCount: { type: Number, default: 1 },
    wordCount: { type: Number, default: 0 },
    characterCount: { type: Number, default: 0 },
    storagePath: { type: String },
    uploadedBy: { type: String, required: true },
  },
  { timestamps: true }
);

export const DocumentModel =
  mongoose.models.Document || mongoose.model<IDocument>('Document', DocumentSchema);
