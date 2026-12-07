import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export type WorkflowExecutionStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'waiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'interrupted';

export interface IWorkflowStepExecutionState {
  stageId: string;
  stageName: string;
  stepType: string;
  agentId: string;
  order: number;
  status: 'pending' | 'running' | 'waiting_approval' | 'completed' | 'failed' | 'skipped' | 'cancelled';
  attempts: number;
  startedAt?: Date;
  completedAt?: Date;
  durationMs?: number;
  branchTaken?: 'true' | 'false' | null;
  outputSummary?: string;
  outputData?: Record<string, any>;
  sources?: any[];
  toolCalls?: any[];
  error?: string | null;
}

export interface IWorkflowExecutionRecord extends MongooseDoc {
  executionId: string;
  workflowId: string;
  workflowName: string;
  workspaceId: string;
  userId: string;
  userName: string;
  triggeredBy: 'manual' | 'scheduled' | 'document_uploaded' | 'user_request' | 'webhook';
  triggerContext: Record<string, any>;
  status: WorkflowExecutionStatus;
  currentStageId: string;
  stepStates: IWorkflowStepExecutionState[];
  contextData: Record<string, any>;
  pauseRequested: boolean;
  cancelRequested: boolean;
  approvalId?: string | null;
  generatedReportId?: string | null;
  error?: string | null;
  startedAt: Date;
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const WorkflowExecutionSchema = new Schema<IWorkflowExecutionRecord>(
  {
    executionId: { type: String, required: true, unique: true, index: true },
    workflowId: { type: String, required: true, index: true },
    workflowName: { type: String, required: true },
    workspaceId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    userName: { type: String, required: true },
    triggeredBy: {
      type: String,
      enum: ['manual', 'scheduled', 'document_uploaded', 'user_request', 'webhook'],
      default: 'manual',
    },
    triggerContext: { type: Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['queued', 'running', 'paused', 'waiting_approval', 'completed', 'failed', 'cancelled', 'interrupted'],
      default: 'queued',
      index: true,
    },
    currentStageId: { type: String, default: '' },
    stepStates: [
      {
        stageId: { type: String, required: true },
        stageName: { type: String, required: true },
        stepType: { type: String, required: true },
        agentId: { type: String, required: true },
        order: { type: Number, required: true },
        status: {
          type: String,
          enum: ['pending', 'running', 'waiting_approval', 'completed', 'failed', 'skipped', 'cancelled'],
          default: 'pending',
        },
        attempts: { type: Number, default: 0 },
        startedAt: { type: Date },
        completedAt: { type: Date },
        durationMs: { type: Number },
        branchTaken: { type: String, default: null },
        outputSummary: { type: String, default: '' },
        outputData: { type: Schema.Types.Mixed, default: {} },
        sources: { type: [Schema.Types.Mixed], default: [] },
        toolCalls: { type: [Schema.Types.Mixed], default: [] },
        error: { type: String, default: null },
      },
    ],
    contextData: { type: Schema.Types.Mixed, default: {} },
    pauseRequested: { type: Boolean, default: false },
    cancelRequested: { type: Boolean, default: false },
    approvalId: { type: String, default: null },
    generatedReportId: { type: String, default: null },
    error: { type: String, default: null },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

WorkflowExecutionSchema.index({ workspaceId: 1, workflowId: 1, createdAt: -1 });

export const WorkflowExecutionModel =
  mongoose.models.WorkflowExecution ||
  mongoose.model<IWorkflowExecutionRecord>('WorkflowExecution', WorkflowExecutionSchema);
