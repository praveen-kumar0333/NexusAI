import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export interface IMessageSource {
  documentId?: string;
  documentTitle?: string;
  filename?: string;
  pageNumber?: number;
  chunkIndex?: number;
  excerpt?: string;
  snippet?: string;
  relevanceScore?: number;
}

export interface IMessage extends MongooseDoc {
  conversationId: string;
  sender: {
    type: 'user' | 'agent' | 'system';
    id: string;
    name: string;
  };
  content: string;
  mode?: 'general' | 'knowledge' | 'orchestrated';
  sources: IMessageSource[];
  toolInvocations: any[];
  tokensEstimated: number;
  createdAt: Date;
  updatedAt: Date;
}

const MessageSchema = new Schema<IMessage>(
  {
    conversationId: { type: String, required: true, index: true },
    sender: {
      type: {
        type: String,
        enum: ['user', 'agent', 'system'],
        required: true,
      },
      id: { type: String, required: true },
      name: { type: String, required: true },
    },
    content: { type: String, required: true },
    mode: { type: String, enum: ['general', 'knowledge', 'orchestrated'], default: 'general' },
    sources: [
      {
        documentId: { type: String },
        documentTitle: { type: String },
        filename: { type: String },
        pageNumber: { type: Number },
        chunkIndex: { type: Number },
        excerpt: { type: String },
        snippet: { type: String },
        relevanceScore: { type: Number },
      },
    ],
    toolInvocations: [Schema.Types.Mixed],
    tokensEstimated: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const MessageModel =
  mongoose.models.Message || mongoose.model<IMessage>('Message', MessageSchema);
