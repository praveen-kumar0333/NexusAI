import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export interface IApprovalRequest extends MongooseDoc {
  approvalId: string;
  workspaceId: string;
  workflowId: string;
  workflowName: string;
  executionId: string;
  stageId: string;
  stageName: string;
  requestedBy: string;
  requestedByName: string;
  actionType: string;
  proposedAction: string;
  evidence: {
    summary?: string;
    reportTitle?: string;
    reportContent?: string;
    structuredReport?: Record<string, any>;
    metrics?: any[];
    sources?: any[];
    reviewSummary?: Record<string, any> | null;
  };
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  decisionBy?: string | null;
  decisionByName?: string | null;
  decisionComment?: string | null;
  decidedAt?: Date | null;
  createdReportId?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const ApprovalRequestSchema = new Schema<IApprovalRequest>(
  {
    approvalId: { type: String, required: true, unique: true, index: true },
    workspaceId: { type: String, required: true, index: true },
    workflowId: { type: String, required: true, index: true },
    workflowName: { type: String, required: true },
    executionId: { type: String, required: true, index: true },
    stageId: { type: String, required: true },
    stageName: { type: String, required: true },
    requestedBy: { type: String, required: true },
    requestedByName: { type: String, required: true },
    actionType: { type: String, default: 'publish_executive_report' },
    proposedAction: { type: String, required: true },
    evidence: { type: Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'cancelled'],
      default: 'pending',
      index: true,
    },
    decisionBy: { type: String, default: null },
    decisionByName: { type: String, default: null },
    decisionComment: { type: String, default: null },
    decidedAt: { type: Date, default: null },
    createdReportId: { type: String, default: null },
  },
  { timestamps: true }
);

ApprovalRequestSchema.index({ workspaceId: 1, status: 1, createdAt: -1 });

export const ApprovalRequestModel =
  mongoose.models.ApprovalRequest ||
  mongoose.model<IApprovalRequest>('ApprovalRequest', ApprovalRequestSchema);
