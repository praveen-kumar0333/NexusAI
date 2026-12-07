export interface User {
  id: string;
  name: string;
  email: string;
  role: 'superadmin' | 'admin' | 'analyst' | 'member';
  avatarUrl?: string;
  activeWorkspaceId: string;
}

export interface WorkspaceSettings {
  allowAgentAutonomousActions: boolean;
  requireApprovalForTools: boolean;
  defaultModel: string;
  maxContextTokens: number;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  settings: WorkspaceSettings;
  stats?: {
    totalConversations: number;
    totalDocuments: number;
    activeAgents: number;
    completedWorkflows: number;
  };
  recentActivities?: Activity[];
  createdAt: string;
}

export interface Conversation {
  id: string;
  workspaceId: string;
  userId: string;
  title: string;
  agentId: string;
  isPinned: boolean;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MessageSource {
  documentId?: string;
  documentTitle?: string;
  filename?: string;
  pageNumber?: number;
  page_number?: number;
  chunkIndex?: number;
  excerpt?: string;
  snippet?: string;
  relevanceScore?: number;
  relevance_score?: number;
}

export interface Message {
  id: string;
  conversationId: string;
  sender: {
    type: 'user' | 'agent' | 'system';
    id: string;
    name: string;
  };
  content: string;
  mode?: 'general' | 'knowledge' | 'orchestrated';
  sources?: MessageSource[];
  toolInvocations?: any[];
  tokensEstimated: number;
  createdAt: string;
}

export interface DocumentItem {
  id: string;
  workspaceId: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  status: 'pending' | 'processing' | 'indexed' | 'error';
  indexingStatus: 'uploaded' | 'processing' | 'embedding' | 'indexed' | 'failed';
  chunkCount: number;
  embeddingModel?: string;
  indexedAt?: string;
  processingError?: string;
  pageCount?: number;
  wordCount?: number;
  characterCount?: number;
  rawTextPreview?: string;
  summary?: string;
  uploadedBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Agent {
  id: string;
  agentId: string;
  name: string;
  role: string;
  description: string;
  avatarIcon: string;
  status: 'idle' | 'busy' | 'offline';
  enabled?: boolean;
  capabilities: string[];
  metrics: {
    tasksCompleted: number;
    successRate: number;
    lastActiveAt: string;
  };
}

export interface ExecutionActivity {
  agentId: string;
  agentName: string;
  action: string;
  status: string;
  summary: string;
  timestamp: string;
}

export interface ExecutionToolCall {
  agentId?: string;
  toolName: string;
  args: Record<string, any>;
  result: any;
  status: 'completed' | 'failed';
  durationMs: number;
  error?: string | null;
}

export interface AgentExecution {
  id: string;
  executionId: string;
  workspaceId: string;
  userId: string;
  request: string;
  plan?: {
    objective_summary?: string;
    complexity?: string;
    selected_agents?: string[];
    recommended_tools?: string[];
    steps?: Array<{ step: number; agent: string; action: string; tool?: string }>;
  } | null;
  selectedAgents: string[];
  enabledAgents: string[];
  activities: ExecutionActivity[];
  toolCalls: ExecutionToolCall[];
  sources: MessageSource[];
  analyticalComputations?: Record<string, any>;
  reviewSummary?: {
    approved?: boolean;
    quality_score?: number;
    feedback?: string;
    missing_evidence?: string[];
    unsupported_claims?: string[];
  } | null;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
  currentAgent: string;
  stepCount: number;
  revisionCount: number;
  stepStatuses?: Record<string, string>;
  checkpointAvailable?: boolean;
  lastCheckpointAt?: string | null;
  interruptedReason?: string | null;
  finalResponse: string;
  error?: string | null;
  createdAt: string;
  completedAt?: string | null;
}

export interface AgentExecutionCheckpoint {
  executionId: string;
  checkpointAvailable: boolean;
  status?: string;
  currentAgent?: string;
  stepCount?: number;
  nextNodes?: string[];
  stepStatuses?: Record<string, string>;
  updatedAt?: string;
  error?: string;
}

export type WorkflowStepType =
  | 'rag_retrieval'
  | 'agent_task'
  | 'data_analysis'
  | 'report_generation'
  | 'human_approval'
  | 'condition';

export interface WorkflowCondition {
  field: string;
  operator: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'neq' | 'contains' | 'truthy';
  value?: string | number | boolean;
  trueNextStageId?: string;
  falseNextStageId?: string;
}

export interface WorkflowRetryPolicy {
  maxRetries: number;
  backoffMs: number;
}

export interface WorkflowTriggerConfig {
  schedule?: {
    enabled: boolean;
    runAt?: string;
    recurrence: 'once' | 'daily' | 'weekly' | 'monthly';
    timezone: string;
    nextRunAt?: string | null;
    lastRunAt?: string | null;
  };
  documentFilter?: {
    mimeTypes?: string[];
    filenameContains?: string;
  };
  userRequestPattern?: string;
}

export interface WorkflowStage {
  id: string;
  name: string;
  stepType?: WorkflowStepType;
  agentId: string;
  order: number;
  description: string;
  requiresApproval: boolean;
  status: 'pending' | 'in_progress' | 'waiting_approval' | 'completed' | 'failed' | 'skipped';
  condition?: WorkflowCondition;
  retryPolicy?: WorkflowRetryPolicy;
  config: Record<string, any>;
  lastOutput?: any;
}

export interface WorkflowExecution {
  executionId: string;
  startedAt: string;
  completedAt?: string;
  triggeredBy: string;
  status:
    | 'queued'
    | 'running'
    | 'paused'
    | 'waiting_approval'
    | 'completed'
    | 'failed'
    | 'cancelled'
    | 'interrupted';
  currentStageId: string;
  stageResults: Record<string, any>;
}

export interface WorkflowStepExecutionState {
  stageId: string;
  stageName: string;
  stepType: WorkflowStepType;
  agentId: string;
  order: number;
  status:
    | 'pending'
    | 'running'
    | 'waiting_approval'
    | 'completed'
    | 'failed'
    | 'skipped'
    | 'cancelled'
    | 'interrupted';
  attempts: number;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  outputSummary: string;
  outputData?: Record<string, any>;
  sources?: MessageSource[];
  toolCalls?: ExecutionToolCall[];
  branchTaken?: 'true' | 'false';
  error?: string | null;
}

export interface WorkflowExecutionRecord {
  id: string;
  executionId: string;
  workflowId: string;
  workflowName: string;
  workspaceId: string;
  userId: string;
  userName: string;
  triggeredBy: 'manual' | 'scheduled' | 'document_uploaded' | 'user_request' | 'webhook';
  triggerContext?: Record<string, any>;
  status:
    | 'queued'
    | 'running'
    | 'paused'
    | 'waiting_approval'
    | 'completed'
    | 'failed'
    | 'cancelled'
    | 'interrupted';
  currentStageId: string;
  stepStates: WorkflowStepExecutionState[];
  approvalId?: string | null;
  generatedReportId?: string | null;
  error?: string | null;
  startedAt: string;
  completedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface Workflow {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  triggerType: 'manual' | 'document_uploaded' | 'scheduled' | 'user_request' | 'webhook';
  triggerConfig?: WorkflowTriggerConfig;
  status: 'draft' | 'active' | 'paused' | 'completed' | 'archived';
  stages: WorkflowStage[];
  executionHistory: WorkflowExecution[];
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ScheduledJob {
  id: string;
  jobId: string;
  workflowId: string;
  workflowName: string;
  workspaceId: string;
  scheduledFor: string;
  timezone: string;
  recurrence: 'once' | 'daily' | 'weekly' | 'monthly';
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  executionId?: string | null;
  lastError?: string | null;
  dispatchedAt?: string | null;
  completedAt?: string | null;
}

export interface ApprovalRequest {
  id: string;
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
    metrics?: ReportMetric[];
    sources?: MessageSource[];
    reviewSummary?: {
      approved?: boolean;
      quality_score?: number;
      feedback?: string;
    } | null;
  };
  status: 'pending' | 'approved' | 'rejected';
  decisionBy?: string | null;
  decisionByName?: string | null;
  decisionComment?: string | null;
  decidedAt?: string | null;
  createdReportId?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface Activity {
  id: string;
  workspaceId: string;
  userId: string;
  userName: string;
  actionType: string;
  entityType: 'conversation' | 'document' | 'agent' | 'workflow' | 'workspace' | 'report' | 'approval';
  entityId: string;
  entityTitle: string;
  description: string;
  metadata?: Record<string, any>;
  createdAt: string;
}

export interface ReportMetric {
  label: string;
  value: string;
  delta?: string;
}

export interface RevenueComparison {
  period: string;
  current: string;
  previous: string;
  variance: string;
}

export interface GrowthCalculation {
  metric: string;
  rate: string;
  basis?: string;
}

export interface Report {
  id: string;
  workspaceId: string;
  title: string;
  category:
    | 'executive_summary'
    | 'financial_review'
    | 'workflow_output'
    | 'market_intel'
    | 'operations'
    | 'agent_audit'
    | 'knowledge_gap';
  format: 'markdown' | 'pdf' | 'json';
  status: 'ready' | 'generating' | 'failed';
  summary: string;
  executiveSummary?: string;
  keyFindings?: string[];
  metrics?: ReportMetric[];
  revenueComparisons?: RevenueComparison[];
  growthCalculations?: GrowthCalculation[];
  trendsAndAnomalies?: string[];
  recommendations?: string[];
  unavailableInformation?: string[];
  sources?: MessageSource[];
  dateRange?: string;
  workflowId?: string;
  workflowExecutionId?: string;
  approvalId?: string;
  createdBy?: string;
  authorAgentId?: string;
  content: string;
  createdAt: string;
  updatedAt?: string;
}

export interface SystemHealth {
  status: string;
  timestamp: string;
  service: string;
  version: string;
  environment: string;
  integrations: {
    database: {
      configured: boolean;
      connected: boolean;
      readyState: number;
      engine: string;
    };
    aiService: {
      connected: boolean;
      status: string;
      endpoint: string;
    };
  };
}
