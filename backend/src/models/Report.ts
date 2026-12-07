import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export type ReportCategory =
  | 'executive_summary'
  | 'financial_review'
  | 'workflow_output'
  | 'market_intel'
  | 'operations'
  | 'agent_audit'
  | 'knowledge_gap';

export interface IReport extends MongooseDoc {
  workspaceId: string;
  title: string;
  category: ReportCategory;
  format: 'markdown' | 'pdf' | 'json';
  status: 'ready' | 'generating' | 'failed';
  summary: string;
  executiveSummary?: string;
  keyFindings?: string[];
  metrics?: Array<{ label: string; value: string; delta?: string }>;
  revenueComparisons?: Array<{ period: string; current: string; previous: string; variance?: string }>;
  growthCalculations?: Array<{ metric: string; rate: string; basis?: string }>;
  trendsAndAnomalies?: string[];
  recommendations?: string[];
  unavailableInformation?: string[];
  sources?: Array<{
    documentId?: string;
    filename?: string;
    page_number?: number;
    chunk_index?: number;
    score?: number;
    snippet?: string;
  }>;
  dateRange?: string;
  workflowId?: string;
  workflowExecutionId?: string;
  approvalId?: string;
  createdBy?: string;
  authorAgentId?: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}

const ReportSchema = new Schema<IReport>(
  {
    workspaceId: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: [
        'executive_summary',
        'financial_review',
        'workflow_output',
        'market_intel',
        'operations',
        'agent_audit',
        'knowledge_gap',
      ],
      default: 'executive_summary',
      index: true,
    },
    format: {
      type: String,
      enum: ['markdown', 'pdf', 'json'],
      default: 'markdown',
    },
    status: {
      type: String,
      enum: ['ready', 'generating', 'failed'],
      default: 'ready',
    },
    summary: { type: String, default: '' },
    executiveSummary: { type: String, default: '' },
    keyFindings: { type: [String], default: [] },
    metrics: { type: [Schema.Types.Mixed], default: [] },
    revenueComparisons: { type: [Schema.Types.Mixed], default: [] },
    growthCalculations: { type: [Schema.Types.Mixed], default: [] },
    trendsAndAnomalies: { type: [String], default: [] },
    recommendations: { type: [String], default: [] },
    unavailableInformation: { type: [String], default: [] },
    sources: { type: [Schema.Types.Mixed], default: [] },
    dateRange: { type: String, default: '' },
    workflowId: { type: String, default: '' },
    workflowExecutionId: { type: String, default: '' },
    approvalId: { type: String, default: '' },
    createdBy: { type: String, default: '' },
    authorAgentId: { type: String, default: 'agent_report_01' },
    content: { type: String, required: true },
  },
  { timestamps: true }
);

ReportSchema.index({ workspaceId: 1, createdAt: -1 });

export const ReportModel =
  mongoose.models.Report || mongoose.model<IReport>('Report', ReportSchema);
