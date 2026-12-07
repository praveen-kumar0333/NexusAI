import bcrypt from 'bcryptjs';

export interface StoreUser {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'superadmin' | 'admin' | 'analyst' | 'member';
  avatarUrl?: string;
  activeWorkspaceId: string;
  createdAt: string;
}

export interface StoreWorkspace {
  id: string;
  name: string;
  slug: string;
  ownerId: string;
  members: { userId: string; role: string; joinedAt: string }[];
  settings: {
    allowAgentAutonomousActions: boolean;
    requireApprovalForTools: boolean;
    defaultModel: string;
    maxContextTokens: number;
  };
  createdAt: string;
}

export interface StoreConversation {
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

export interface StoreMessage {
  id: string;
  conversationId: string;
  sender: {
    type: 'user' | 'agent' | 'system';
    id: string;
    name: string;
  };
  content: string;
  sources: { documentId: string; documentTitle: string; snippet: string }[];
  toolInvocations: any[];
  tokensEstimated: number;
  createdAt: string;
}

export interface StoreDocument {
  id: string;
  workspaceId: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  status: 'pending' | 'processing' | 'indexed' | 'error';
  chunkCount: number;
  rawTextPreview?: string;
  summary?: string;
  uploadedBy: string;
  createdAt: string;
}

export interface StoreAgent {
  id: string;
  agentId: string;
  name: string;
  role: string;
  description: string;
  avatarIcon: string;
  status: 'idle' | 'busy' | 'offline';
  capabilities: string[];
  systemPromptPreset?: string;
  metrics: {
    tasksCompleted: number;
    successRate: number;
    lastActiveAt: string;
  };
  createdAt: string;
}

export interface StoreWorkflowStage {
  id: string;
  name: string;
  agentId: string;
  order: number;
  description: string;
  requiresApproval: boolean;
  status: 'pending' | 'in_progress' | 'waiting_approval' | 'completed' | 'failed' | 'skipped';
  config: Record<string, any>;
  lastOutput?: any;
}

export interface StoreWorkflow {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  triggerType: 'manual' | 'document_uploaded' | 'scheduled' | 'webhook';
  status: 'draft' | 'active' | 'paused' | 'completed' | 'archived';
  stages: StoreWorkflowStage[];
  executionHistory: {
    executionId: string;
    startedAt: string;
    completedAt?: string;
    triggeredBy: string;
    status: 'running' | 'completed' | 'failed' | 'paused';
    currentStageId: string;
    stageResults: Record<string, any>;
  }[];
  createdBy: string;
  createdAt: string;
}

export interface StoreActivity {
  id: string;
  workspaceId: string;
  userId: string;
  userName: string;
  actionType: string;
  entityType: 'conversation' | 'document' | 'agent' | 'workflow' | 'workspace' | 'report';
  entityId: string;
  entityTitle: string;
  description: string;
  metadata?: Record<string, any>;
  createdAt: string;
}

export interface StoreReport {
  id: string;
  workspaceId: string;
  title: string;
  category: 'market_intel' | 'operations' | 'agent_audit' | 'knowledge_gap';
  format: 'markdown' | 'pdf' | 'json';
  status: 'ready' | 'generating' | 'failed';
  summary: string;
  authorAgentId?: string;
  content: string;
  createdAt: string;
}

class InMemoryDataStore {
  users: StoreUser[] = [];
  workspaces: StoreWorkspace[] = [];
  conversations: StoreConversation[] = [];
  messages: StoreMessage[] = [];
  documents: StoreDocument[] = [];
  agents: StoreAgent[] = [];
  workflows: StoreWorkflow[] = [];
  activities: StoreActivity[] = [];
  reports: StoreReport[] = [];

  constructor() {
    this.seedDefaults();
  }

  private seedDefaults() {
    // 1. Initial 4 Specialized Agents requested in Stage 1
    this.agents = [
      {
        id: 'agent_1',
        agentId: 'agent_research_01',
        name: 'Research Agent',
        role: 'Information Retrieval & Knowledge Synthesis',
        description: 'Searches internal knowledge bases, extracts facts from PDFs/spreadsheets, synthesizes intelligence briefs, and generates verified citations.',
        avatarIcon: 'Search',
        status: 'idle',
        capabilities: [
          'vector_semantic_search',
          'document_fact_extraction',
          'cross_source_synthesis',
          'citation_generation'
        ],
        metrics: {
          tasksCompleted: 0,
          successRate: 100,
          lastActiveAt: new Date().toISOString()
        },
        createdAt: new Date().toISOString()
      },
      {
        id: 'agent_2',
        agentId: 'agent_analyst_01',
        name: 'Data Analyst Agent',
        role: 'Quantitative Analysis & Business Intelligence',
        description: 'Analyzes tabular metrics, computes KPIs, detects statistical anomalies in performance logs, and produces structured data breakdowns.',
        avatarIcon: 'BarChart3',
        status: 'idle',
        capabilities: [
          'csv_excel_parsing',
          'kpi_computation',
          'anomaly_detection',
          'structured_json_chart_generation'
        ],
        metrics: {
          tasksCompleted: 0,
          successRate: 100,
          lastActiveAt: new Date().toISOString()
        },
        createdAt: new Date().toISOString()
      },
      {
        id: 'agent_3',
        agentId: 'agent_planning_01',
        name: 'Planning Agent',
        role: 'Strategic Workflow & Goal Decomposition',
        description: 'Deconstructs multi-step business objectives into sequential executable stages, resolves interdependencies, and constructs automated execution DAGs.',
        avatarIcon: 'GitBranch',
        status: 'idle',
        capabilities: [
          'goal_decomposition',
          'dag_dependency_resolution',
          'approval_milestone_injection',
          'contingency_branching'
        ],
        metrics: {
          tasksCompleted: 0,
          successRate: 100,
          lastActiveAt: new Date().toISOString()
        },
        createdAt: new Date().toISOString()
      },
      {
        id: 'agent_4',
        agentId: 'agent_execution_01',
        name: 'Execution Agent',
        role: 'Autonomous Action & Tool Invocation Guard',
        description: 'Executes verified workflow tasks, calls external API webhooks, updates systems of record, and gates sensitive actions behind human approvals.',
        avatarIcon: 'Zap',
        status: 'idle',
        capabilities: [
          'api_tool_invocation',
          'human_approval_gatekeeper',
          'rollback_transaction_handler',
          'audit_trail_logger'
        ],
        metrics: {
          tasksCompleted: 0,
          successRate: 100,
          lastActiveAt: new Date().toISOString()
        },
        createdAt: new Date().toISOString()
      }
    ];

    // Seed default demo workspace and demo user
    const defaultWorkspaceId = 'ws_default_nexus';
    const defaultUserId = 'user_demo_01';

    const salt = bcrypt.genSaltSync(10);
    const passwordHash = bcrypt.hashSync('nexus123456', salt);

    this.users.push({
      id: defaultUserId,
      name: 'Executive Analyst',
      email: 'analyst@nexusai.enterprise',
      passwordHash,
      role: 'admin',
      avatarUrl: '',
      activeWorkspaceId: defaultWorkspaceId,
      createdAt: new Date().toISOString()
    });

    this.workspaces.push({
      id: defaultWorkspaceId,
      name: 'Acme Global Operations',
      slug: 'acme-global-operations',
      ownerId: defaultUserId,
      members: [
        { userId: defaultUserId, role: 'owner', joinedAt: new Date().toISOString() }
      ],
      settings: {
        allowAgentAutonomousActions: false,
        requireApprovalForTools: true,
        defaultModel: 'gemini-2.5-flash',
        maxContextTokens: 8192
      },
      createdAt: new Date().toISOString()
    });

    // Note: Conversations, Documents, Workflows are left empty (0 items)
    // so that real zero states are shown as mandated by rule 2 and rule 4D!
  }

  logActivity(
    workspaceId: string,
    userId: string,
    userName: string,
    actionType: string,
    entityType: 'conversation' | 'document' | 'agent' | 'workflow' | 'workspace' | 'report',
    entityId: string,
    entityTitle: string,
    description: string,
    metadata?: Record<string, any>
  ): StoreActivity {
    const act: StoreActivity = {
      id: `act_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      workspaceId,
      userId,
      userName,
      actionType,
      entityType,
      entityId,
      entityTitle,
      description,
      metadata,
      createdAt: new Date().toISOString()
    };
    this.activities.unshift(act);
    return act;
  }
}

export const store = new InMemoryDataStore();
