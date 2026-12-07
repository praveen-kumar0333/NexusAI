import {
  User,
  Workspace,
  Conversation,
  Message,
  DocumentItem,
  Agent,
  AgentExecution,
  AgentExecutionCheckpoint,
  Workflow,
  WorkflowExecutionRecord,
  ScheduledJob,
  ApprovalRequest,
  Report,
  SystemHealth,
} from '../types/index.ts';

const rawApiUrl = import.meta.env.VITE_API_URL?.trim();
const isLegacySplitPort = rawApiUrl ? /^https?:\/\/(localhost|127\.0\.0\.1):5000\/?$/i.test(rawApiUrl) : false;
const BASE_URL =
  rawApiUrl && !isLegacySplitPort
    ? `${rawApiUrl.replace(/\/$/, '')}/api/v1`
    : '/api/v1';

class ApiClient {
  private token: string | null = null;

  setToken(token: string | null) {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<{ success: boolean; data?: T; error?: { message: string; code?: string } }> {
    const url = `${BASE_URL}${endpoint}`;
    const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
    const headers: Record<string, string> = {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers as Record<string, string>),
    };

    const activeToken = this.getToken();
    if (activeToken) {
      headers['Authorization'] = `Bearer ${activeToken}`;
    }

    try {
      const res = await fetch(url, {
        ...options,
        headers,
        credentials: 'include',
      });

      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        return {
          success: false,
          error: {
            message: json.error?.message || `HTTP error ${res.status}: ${res.statusText}`,
            code: json.error?.code || 'REQUEST_FAILED',
          },
        };
      }

      return {
        success: true,
        data: json.data !== undefined ? json.data : json,
      };
    } catch (err: any) {
      return {
        success: false,
        error: {
          message: err.message || 'Network error occurred.',
          code: 'NETWORK_ERROR',
        },
      };
    }
  }

  // Health
  async getHealth(): Promise<SystemHealth | null> {
    const res = await this.request<SystemHealth>('/health');
    return res.data || null;
  }

  // Auth
  async login(credentials: { email: string; password: string }) {
    return this.request<{ token: string; user: User; workspace: Workspace }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
  }

  async register(payload: { name: string; email: string; password: string }) {
    return this.request<{ token: string; user: User; workspace: Workspace }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getCurrentUser() {
    return this.request<{ user: User; workspace: Workspace }>('/auth/me');
  }

  async logout() {
    return this.request<{ success: boolean }>('/auth/logout', {
      method: 'POST',
    });
  }

  async updateProfile(payload: { name?: string; activeWorkspaceId?: string }) {
    return this.request<{ id: string; name: string; email: string }>('/users/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  // Workspaces
  async listWorkspaces() {
    return this.request<Workspace[]>('/workspaces');
  }

  async getWorkspace(id: string) {
    return this.request<Workspace>(`/workspaces/${id}`);
  }

  async createWorkspace(payload: { name: string; settings?: any }) {
    return this.request<Workspace>('/workspaces', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateWorkspace(id: string, payload: { name?: string; settings?: any }) {
    return this.request<Workspace>(`/workspaces/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  // Conversations & Chat
  async listConversations(workspaceId: string) {
    return this.request<Conversation[]>(`/conversations?workspaceId=${workspaceId}`);
  }

  async createConversation(payload: { workspaceId: string; title?: string; agentId?: string }) {
    return this.request<Conversation>('/conversations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async deleteConversation(id: string) {
    return this.request<{ id: string }>(`/conversations/${id}`, {
      method: 'DELETE',
    });
  }

  async listMessages(conversationId: string) {
    return this.request<Message[]>(`/conversations/${conversationId}/messages`);
  }

  async sendMessage(
    conversationId: string,
    payload: { content: string; agentId?: string; mode?: 'general' | 'knowledge' | 'orchestrated' }
  ) {
    return this.request<{
      userMessage: Message;
      assistantMessage: Message;
      conversation: Conversation;
    }>(`/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Documents & RAG
  async listDocuments(workspaceId: string) {
    return this.request<DocumentItem[]>(`/documents?workspaceId=${workspaceId}`);
  }

  async uploadDocument(payload: {
    workspaceId: string;
    title: string;
    content: string;
    originalFilename: string;
    mimeType?: string;
    sizeBytes?: number;
  }) {
    return this.request<DocumentItem>('/documents/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async uploadDocumentFile(formData: FormData) {
    return this.request<DocumentItem>('/documents/upload', {
      method: 'POST',
      body: formData,
    });
  }

  async reindexDocument(id: string) {
    return this.request<{ id: string; indexingStatus: string; chunkCount: number }>(
      `/documents/${id}/reindex`,
      {
        method: 'POST',
      }
    );
  }

  async queryKnowledgeBase(workspaceId: string, query: string, topK: number = 4) {
    return this.request<any[]>('/documents/query', {
      method: 'POST',
      body: JSON.stringify({ workspaceId, query, topK }),
    });
  }

  async deleteDocument(id: string) {
    return this.request<{ id: string }>(`/documents/${id}`, {
      method: 'DELETE',
    });
  }

  // Agents & LangGraph Multi-Agent Orchestration
  async listAgents() {
    return this.request<Agent[]>('/agents');
  }

  async listAgentTools() {
    return this.request<any[]>('/agents/tools');
  }

  async updateAgentStatus(agentId: string, status: 'idle' | 'busy' | 'offline') {
    return this.request<Agent>(`/agents/${agentId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  }

  async toggleAgent(agentId: string, enabled?: boolean) {
    return this.request<Agent>(`/agents/${agentId}/toggle`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  }

  async executeSingleAgent(
    agentId: string,
    payload: { workspaceId: string; description: string; context?: Record<string, any> }
  ) {
    return this.request<any>(`/agents/${agentId}/execute`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async startExecution(payload: {
    workspaceId: string;
    request: string;
    waitForCompletion?: boolean;
    maxSteps?: number;
    maxRevisions?: number;
  }) {
    return this.request<AgentExecution>('/agents/executions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async listExecutions(workspaceId: string) {
    return this.request<AgentExecution[]>(`/agents/executions?workspaceId=${encodeURIComponent(workspaceId)}`);
  }

  async getExecution(executionId: string) {
    return this.request<AgentExecution>(`/agents/executions/${encodeURIComponent(executionId)}`);
  }

  async getExecutionActivities(executionId: string) {
    return this.request<{
      executionId: string;
      status: string;
      currentAgent: string;
      activities: any[];
      toolCalls: any[];
    }>(`/agents/executions/${encodeURIComponent(executionId)}/activities`);
  }

  async getExecutionCheckpoint(executionId: string) {
    return this.request<AgentExecutionCheckpoint>(
      `/agents/executions/${encodeURIComponent(executionId)}/checkpoint`
    );
  }

  async resumeExecution(executionId: string, waitForCompletion: boolean = false) {
    return this.request<AgentExecution>(
      `/agents/executions/${encodeURIComponent(executionId)}/resume`,
      {
        method: 'POST',
        body: JSON.stringify({ waitForCompletion }),
      }
    );
  }

  async cancelExecution(executionId: string) {
    return this.request<AgentExecution>(`/agents/executions/${encodeURIComponent(executionId)}/cancel`, {
      method: 'POST',
    });
  }

  // Workflows & Automation Engine
  async listWorkflows(workspaceId: string) {
    return this.request<Workflow[]>(`/workflows?workspaceId=${encodeURIComponent(workspaceId)}`);
  }

  async getWorkflow(id: string) {
    return this.request<Workflow>(`/workflows/${encodeURIComponent(id)}`);
  }

  async createWorkflow(payload: {
    workspaceId: string;
    name: string;
    description: string;
    triggerType?: string;
    triggerConfig?: any;
    status?: string;
    stages?: any[];
  }) {
    return this.request<Workflow>('/workflows', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateWorkflow(
    id: string,
    payload: {
      name?: string;
      description?: string;
      triggerType?: string;
      triggerConfig?: any;
      status?: string;
      stages?: any[];
    }
  ) {
    return this.request<Workflow>(`/workflows/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  async duplicateWorkflow(id: string) {
    return this.request<Workflow>(`/workflows/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
    });
  }

  async deleteWorkflow(id: string) {
    return this.request<{ id: string; name: string }>(`/workflows/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async executeWorkflow(id: string, triggerContext?: Record<string, any>) {
    return this.request<{ workflow: Workflow; execution: WorkflowExecutionRecord }>(
      `/workflows/${encodeURIComponent(id)}/execute`,
      {
        method: 'POST',
        body: JSON.stringify({ triggerContext: triggerContext || {} }),
      }
    );
  }

  async triggerWorkflowByRequest(payload: {
    workspaceId: string;
    request: string;
    workflowId?: string;
    dateRange?: string;
  }) {
    return this.request<WorkflowExecutionRecord>('/workflows/trigger-by-request', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async listWorkflowExecutions(workspaceId: string, workflowId?: string) {
    const q = new URLSearchParams({ workspaceId });
    if (workflowId) q.append('workflowId', workflowId);
    return this.request<WorkflowExecutionRecord[]>(`/workflows/executions?${q.toString()}`);
  }

  async getWorkflowExecution(executionId: string) {
    return this.request<WorkflowExecutionRecord>(
      `/workflows/executions/${encodeURIComponent(executionId)}`
    );
  }

  async pauseWorkflowExecution(executionId: string) {
    return this.request<WorkflowExecutionRecord>(
      `/workflows/executions/${encodeURIComponent(executionId)}/pause`,
      { method: 'POST' }
    );
  }

  async resumeWorkflowExecution(executionId: string) {
    return this.request<WorkflowExecutionRecord>(
      `/workflows/executions/${encodeURIComponent(executionId)}/resume`,
      { method: 'POST' }
    );
  }

  async retryWorkflowExecution(executionId: string) {
    return this.request<WorkflowExecutionRecord>(
      `/workflows/executions/${encodeURIComponent(executionId)}/retry`,
      { method: 'POST' }
    );
  }

  async cancelWorkflowExecution(executionId: string) {
    return this.request<WorkflowExecutionRecord>(
      `/workflows/executions/${encodeURIComponent(executionId)}/cancel`,
      { method: 'POST' }
    );
  }

  async listScheduledJobs(workspaceId: string) {
    return this.request<ScheduledJob[]>(
      `/workflows/scheduled-jobs?workspaceId=${encodeURIComponent(workspaceId)}`
    );
  }

  async approveStage(workflowId: string, stageId: string, comment?: string) {
    return this.request<Workflow>(
      `/workflows/${encodeURIComponent(workflowId)}/stages/${encodeURIComponent(stageId)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ comment }),
      }
    );
  }

  // Human Approval Center
  async listApprovals(workspaceId: string, status: string = 'all') {
    const q = new URLSearchParams({ workspaceId, status });
    return this.request<ApprovalRequest[]>(`/approvals?${q.toString()}`);
  }

  async getApproval(approvalId: string) {
    return this.request<ApprovalRequest>(`/approvals/${encodeURIComponent(approvalId)}`);
  }

  async decideApproval(
    approvalId: string,
    payload: { decision: 'approved' | 'rejected'; comment?: string }
  ) {
    return this.request<{
      approval: ApprovalRequest;
      executionId: string;
      executionStatus: string | null;
      createdReportId: string | null;
    }>(`/approvals/${encodeURIComponent(approvalId)}/decision`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Reports & Exports
  async listReports(
    workspaceId?: string,
    category?: string,
    filters?: { search?: string; dateFrom?: string; dateTo?: string }
  ) {
    const q = new URLSearchParams();
    if (workspaceId) q.append('workspaceId', workspaceId);
    if (category && category !== 'all') q.append('category', category);
    if (filters?.search?.trim()) q.append('search', filters.search.trim());
    if (filters?.dateFrom) q.append('dateFrom', filters.dateFrom);
    if (filters?.dateTo) q.append('dateTo', filters.dateTo);
    return this.request<Report[]>(`/reports?${q.toString()}`);
  }

  async generateReport(payload: {
    workspaceId: string;
    title: string;
    category?: string;
    summary?: string;
    prompt?: string;
    dateRange?: string;
    content?: string;
    useAI?: boolean;
  }) {
    return this.request<Report>('/reports/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async deleteReport(id: string) {
    return this.request<{ id: string; title: string }>(`/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  async exportReportBlob(
    id: string,
    format: 'pdf' | 'csv'
  ): Promise<{ success: boolean; blob?: Blob; filename?: string; error?: string }> {
    const url = `${BASE_URL}/reports/${encodeURIComponent(id)}/export?format=${format}`;
    const headers: Record<string, string> = {};
    const activeToken = this.getToken();
    if (activeToken) {
      headers['Authorization'] = `Bearer ${activeToken}`;
    }
    try {
      const res = await fetch(url, { headers, credentials: 'include' });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        return {
          success: false,
          error: json.error?.message || `Export failed (${res.status})`,
        };
      }
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const match = disp.match(/filename="?([^";]+)"?/i);
      const filename = match?.[1] || `nexusai-report.${format}`;
      return { success: true, blob, filename };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Export download failed.' };
    }
  }
}

export const api = new ApiClient();
