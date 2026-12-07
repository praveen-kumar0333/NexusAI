import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export type WorkflowStepType =
  | 'rag_retrieval'
  | 'agent_task'
  | 'data_analysis'
  | 'report_generation'
  | 'human_approval'
  | 'condition';

export interface IWorkflowCondition {
  field: string; // e.g., 'sourcesCount' | 'reviewerApproved' | 'hasMetrics' | 'lastOutputContains'
  operator: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'neq' | 'contains' | 'truthy';
  value?: string | number | boolean;
  trueNextStageId?: string;
  falseNextStageId?: string;
}

export interface IWorkflowRetryPolicy {
  maxRetries: number;
  backoffMs: number;
}

export interface IWorkflowStage {
  id: string;
  name: string;
  stepType: WorkflowStepType;
  agentId: string;
  order: number;
  description: string;
  requiresApproval: boolean;
  status: 'pending' | 'in_progress' | 'waiting_approval' | 'completed' | 'failed' | 'skipped';
  condition?: IWorkflowCondition;
  retryPolicy?: IWorkflowRetryPolicy;
  config: Record<string, any>;
  lastOutput?: any;
}

export interface IWorkflowTriggerConfig {
  schedule?: {
    enabled: boolean;
    runAt?: Date | string;
    recurrence: 'once' | 'daily' | 'weekly' | 'monthly';
    timezone: string;
    nextRunAt?: Date | string | null;
    lastRunAt?: Date | string | null;
  };
  documentFilter?: {
    mimeTypes?: string[];
    filenameContains?: string;
  };
  userRequestPattern?: string;
}

export interface IWorkflowExecutionSummary {
  executionId: string;
  startedAt: Date;
  completedAt?: Date;
  triggeredBy: string;
  status: 'queued' | 'running' | 'paused' | 'waiting_approval' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
  currentStageId: string;
  stageResults: Record<string, any>;
}

export interface IWorkflow extends MongooseDoc {
  workspaceId: string;
  name: string;
  description: string;
  triggerType: 'manual' | 'document_uploaded' | 'scheduled' | 'user_request' | 'webhook';
  triggerConfig?: IWorkflowTriggerConfig;
  status: 'draft' | 'active' | 'paused' | 'completed' | 'archived';
  stages: IWorkflowStage[];
  executionHistory: IWorkflowExecutionSummary[];
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const WorkflowSchema = new Schema<IWorkflow>(
  {
    workspaceId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    description: { type: String, required: true },
    triggerType: {
      type: String,
      enum: ['manual', 'document_uploaded', 'scheduled', 'user_request', 'webhook'],
      default: 'manual',
    },
    triggerConfig: {
      schedule: {
        enabled: { type: Boolean, default: false },
        runAt: { type: Date },
        recurrence: {
          type: String,
          enum: ['once', 'daily', 'weekly', 'monthly'],
          default: 'once',
        },
        timezone: { type: String, default: 'UTC' },
        nextRunAt: { type: Date, default: null },
        lastRunAt: { type: Date, default: null },
      },
      documentFilter: {
        mimeTypes: [{ type: String }],
        filenameContains: { type: String, default: '' },
      },
      userRequestPattern: { type: String, default: '' },
    },
    status: {
      type: String,
      enum: ['draft', 'active', 'paused', 'completed', 'archived'],
      default: 'active',
    },
    stages: [
      {
        id: { type: String, required: true },
        name: { type: String, required: true },
        stepType: {
          type: String,
          enum: [
            'rag_retrieval',
            'agent_task',
            'data_analysis',
            'report_generation',
            'human_approval',
            'condition',
          ],
          default: 'agent_task',
        },
        agentId: { type: String, required: true },
        order: { type: Number, required: true },
        description: { type: String, default: '' },
        requiresApproval: { type: Boolean, default: false },
        status: {
          type: String,
          enum: ['pending', 'in_progress', 'waiting_approval', 'completed', 'failed', 'skipped'],
          default: 'pending',
        },
        condition: { type: Schema.Types.Mixed, default: undefined },
        retryPolicy: {
          maxRetries: { type: Number, default: 1, min: 0, max: 3 },
          backoffMs: { type: Number, default: 800, min: 100, max: 10000 },
        },
        config: { type: Schema.Types.Mixed, default: {} },
        lastOutput: { type: Schema.Types.Mixed },
      },
    ],
    executionHistory: [
      {
        executionId: { type: String, required: true },
        startedAt: { type: Date, default: Date.now },
        completedAt: { type: Date },
        triggeredBy: { type: String, required: true },
        status: {
          type: String,
          enum: ['queued', 'running', 'paused', 'waiting_approval', 'completed', 'failed', 'cancelled', 'interrupted'],
          default: 'running',
        },
        currentStageId: { type: String },
        stageResults: { type: Schema.Types.Mixed, default: {} },
      },
    ],
    createdBy: { type: String, required: true },
  },
  { timestamps: true }
);

export const WorkflowModel =
  mongoose.models.Workflow || mongoose.model<IWorkflow>('Workflow', WorkflowSchema);
