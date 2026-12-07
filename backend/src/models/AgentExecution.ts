import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';
import { IMessageSource } from './Message.ts';

export interface IExecutionActivity {
  agentId: string;
  agentName: string;
  action: string;
  status: string;
  summary: string;
  timestamp: string;
}

export interface IExecutionToolCall {
  agentId?: string;
  toolName: string;
  args: Record<string, any>;
  result: any;
  status: 'completed' | 'failed';
  durationMs: number;
  error?: string | null;
}

export interface IAgentExecution extends MongooseDoc {
  executionId: string;
  userId: string;
  workspaceId: string;
  request: string;
  plan?: Record<string, any> | null;
  selectedAgents: string[];
  enabledAgents: string[];
  activities: IExecutionActivity[];
  toolCalls: IExecutionToolCall[];
  sources: IMessageSource[];
  analyticalComputations?: Record<string, any>;
  reviewSummary?: Record<string, any> | null;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
  currentAgent: string;
  stepCount: number;
  revisionCount: number;
  stepStatuses?: Record<string, string>;
  checkpointAvailable?: boolean;
  finalResponse: string;
  error?: string | null;
  interruptedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  completedAt?: Date | null;
}

const AgentExecutionSchema = new Schema<IAgentExecution>(
  {
    executionId: { type: String, required: true, unique: true, index: true },
    userId: { type: String, required: true, index: true },
    workspaceId: { type: String, required: true, index: true },
    request: { type: String, required: true },
    plan: { type: Schema.Types.Mixed, default: null },
    selectedAgents: [{ type: String }],
    enabledAgents: [{ type: String }],
    activities: [
      {
        agentId: { type: String },
        agentName: { type: String },
        action: { type: String },
        status: { type: String },
        summary: { type: String },
        timestamp: { type: String },
      },
    ],
    toolCalls: [
      {
        agentId: { type: String },
        toolName: { type: String },
        args: { type: Schema.Types.Mixed },
        result: { type: Schema.Types.Mixed },
        status: { type: String },
        durationMs: { type: Number },
        error: { type: String },
      },
    ],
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
    analyticalComputations: { type: Schema.Types.Mixed, default: {} },
    reviewSummary: { type: Schema.Types.Mixed, default: null },
    status: {
      type: String,
      enum: ['queued', 'running', 'completed', 'failed', 'cancelled', 'interrupted'],
      default: 'queued',
      index: true,
    },
    currentAgent: { type: String, default: '' },
    stepCount: { type: Number, default: 0 },
    revisionCount: { type: Number, default: 0 },
    stepStatuses: { type: Schema.Types.Mixed, default: {} },
    checkpointAvailable: { type: Boolean, default: true },
    finalResponse: { type: String, default: '' },
    error: { type: String, default: null },
    interruptedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

AgentExecutionSchema.index({ workspaceId: 1, userId: 1, createdAt: -1 });

export const AgentExecutionModel =
  mongoose.models.AgentExecution ||
  mongoose.model<IAgentExecution>('AgentExecution', AgentExecutionSchema);
