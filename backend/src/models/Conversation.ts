import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export interface IConversation extends MongooseDoc {
  workspaceId: string;
  userId: string;
  title: string;
  agentId?: string;
  isPinned: boolean;
  messageCount: number;
  metadata?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

const ConversationSchema = new Schema<IConversation>(
  {
    workspaceId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200, default: 'New Conversation' },
    agentId: { type: String, default: 'general_assistant' },
    isPinned: { type: Boolean, default: false },
    messageCount: { type: Number, default: 0 },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

export const ConversationModel =
  mongoose.models.Conversation || mongoose.model<IConversation>('Conversation', ConversationSchema);
