import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export interface IActivity extends MongooseDoc {
  workspaceId: string;
  userId: string;
  userName: string;
  actionType:
    | 'conversation_created'
    | 'message_sent'
    | 'document_uploaded'
    | 'document_indexed'
    | 'agent_task_dispatched'
    | 'workflow_created'
    | 'workflow_executed'
    | 'workflow_approved'
    | 'workflow_rejected'
    | 'workflow_paused'
    | 'workflow_resumed'
    | 'workflow_retried'
    | 'report_generated'
    | 'report_exported'
    | 'workspace_updated';
  entityType: 'conversation' | 'document' | 'agent' | 'workflow' | 'workspace' | 'report' | 'approval';
  entityId: string;
  entityTitle: string;
  description: string;
  metadata?: Record<string, any>;
  createdAt: Date;
}

const ActivitySchema = new Schema<IActivity>(
  {
    workspaceId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    userName: { type: String, required: true },
    actionType: {
      type: String,
      required: true,
      index: true,
    },
    entityType: {
      type: String,
      enum: ['conversation', 'document', 'agent', 'workflow', 'workspace', 'report', 'approval'],
      required: true,
    },
    entityId: { type: String, required: true },
    entityTitle: { type: String, required: true },
    description: { type: String, required: true },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const ActivityModel =
  mongoose.models.Activity || mongoose.model<IActivity>('Activity', ActivitySchema);
