import { config } from '../config/env.ts';

export class AIServiceProxy {
  private baseUrl: string;
  private secret: string;

  constructor() {
    this.baseUrl = config.AI_SERVICE_URL;
    this.secret = config.AI_SERVICE_SECRET;
  }

  async checkHealth(): Promise<{ available: boolean; data?: any; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/health`, {
        headers: {
          'X-AI-Service-Secret': this.secret,
        },
      });
      if (res.ok) {
        const data = await res.json();
        return { available: true, data };
      }
      return { available: false, error: `HTTP ${res.status}` };
    } catch (err: any) {
      return { available: false, error: err.message };
    }
  }

  async queryAgents(): Promise<any[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/agents/list`, {
        headers: {
          'X-AI-Service-Secret': this.secret,
        },
      });
      if (res.ok) {
        return await res.json();
      }
      return [];
    } catch {
      return [];
    }
  }

  async listTools(): Promise<any[]> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/agents/tools`, {
        headers: {
          'X-AI-Service-Secret': this.secret,
        },
      });
      if (res.ok) {
        return await res.json();
      }
      return [];
    } catch {
      return [];
    }
  }

  async executeSingleAgent(payload: {
    agentType: string;
    taskId: string;
    description: string;
    workspaceId: string;
    context?: Record<string, any>;
    requiresApproval?: boolean;
  }): Promise<{ success: boolean; result?: any; error?: string }> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/v1/agents/execute?agent_type=${encodeURIComponent(payload.agentType)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-AI-Service-Secret': this.secret,
          },
          body: JSON.stringify({
            id: payload.taskId,
            description: payload.description,
            workspace_id: payload.workspaceId,
            context: payload.context || {},
            requires_approval: Boolean(payload.requiresApproval),
          }),
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.detail || `Agent execution error ${res.status}`,
        };
      }
      return { success: true, result: data };
    } catch (err: any) {
      return {
        success: false,
        error: `Failed to execute specialist agent: ${err.message}`,
      };
    }
  }

  async startOrchestration(payload: {
    executionId?: string;
    workspaceId: string;
    userId: string;
    request: string;
    enabledAgents?: string[];
    maxSteps?: number;
    maxRevisions?: number;
    asyncMode?: boolean;
  }): Promise<{ success: boolean; execution?: any; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/agents/orchestrate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AI-Service-Secret': this.secret,
        },
        body: JSON.stringify({
          execution_id: payload.executionId,
          workspace_id: payload.workspaceId,
          user_id: payload.userId,
          request: payload.request,
          enabled_agents: payload.enabledAgents,
          max_steps: payload.maxSteps ?? 12,
          max_revisions: payload.maxRevisions ?? 1,
          async_mode: Boolean(payload.asyncMode),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.detail || `Orchestration error ${res.status}`,
        };
      }
      return { success: true, execution: data.execution };
    } catch (err: any) {
      return {
        success: false,
        error: `Failed to invoke LangGraph orchestrator: ${err.message}`,
      };
    }
  }

  async getOrchestrationStatus(executionId: string): Promise<{
    success: boolean;
    execution?: any;
    error?: string;
  }> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/v1/agents/orchestrate/${encodeURIComponent(executionId)}`,
        {
          headers: {
            'X-AI-Service-Secret': this.secret,
          },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.detail || `Orchestration status HTTP ${res.status}`,
        };
      }
      return { success: true, execution: data.execution };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async cancelOrchestration(executionId: string): Promise<{
    success: boolean;
    execution?: any;
    error?: string;
  }> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/v1/agents/orchestrate/${encodeURIComponent(executionId)}/cancel`,
        {
          method: 'POST',
          headers: {
            'X-AI-Service-Secret': this.secret,
          },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.detail || `Orchestration cancel HTTP ${res.status}`,
        };
      }
      return { success: true, execution: data.execution };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async getOrchestrationCheckpoint(executionId: string): Promise<{
    success: boolean;
    checkpoint?: any;
    error?: string;
  }> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/v1/agents/orchestrate/${encodeURIComponent(executionId)}/checkpoint`,
        {
          headers: {
            'X-AI-Service-Secret': this.secret,
          },
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.detail || `Checkpoint lookup HTTP ${res.status}`,
        };
      }
      return { success: true, checkpoint: data.checkpoint };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async resumeOrchestration(
    executionId: string,
    asyncMode: boolean = true
  ): Promise<{
    success: boolean;
    execution?: any;
    error?: string;
  }> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/v1/agents/orchestrate/${encodeURIComponent(executionId)}/resume`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-AI-Service-Secret': this.secret,
          },
          body: JSON.stringify({ async_mode: asyncMode }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.detail || `Orchestration resume HTTP ${res.status}`,
        };
      }
      return { success: true, execution: data.execution };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async synthesizeReport(payload: {
    workspaceId: string;
    title: string;
    category: string;
    prompt?: string;
    sourceContext?: string;
    dateRange?: string;
  }): Promise<{ success: boolean; report?: any; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/reports/synthesize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AI-Service-Secret': this.secret,
        },
        body: JSON.stringify({
          workspace_id: payload.workspaceId,
          title: payload.title,
          category: payload.category,
          prompt: payload.prompt || '',
          source_context: payload.sourceContext || '',
          date_range: payload.dateRange || '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.detail || `Report synthesis HTTP ${res.status}`,
        };
      }
      return { success: true, report: data.report };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async exportReportPdf(payload: Record<string, any>): Promise<{
    success: boolean;
    pdfBuffer?: Buffer;
    error?: string;
  }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/reports/export-pdf`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AI-Service-Secret': this.secret,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return {
          success: false,
          error: data.detail || `PDF export HTTP ${res.status}`,
        };
      }
      const arr = await res.arrayBuffer();
      return { success: true, pdfBuffer: Buffer.from(arr) };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  }

  async sendChatCompletion(payload: {
    workspaceId: string;
    conversationId: string;
    messages: { role: string; content: string }[];
    mode?: 'general' | 'knowledge';
    agentId?: string;
    model?: string;
  }): Promise<{ success: boolean; text?: string; sources?: any[]; mode?: string; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AI-Service-Secret': this.secret,
        },
        body: JSON.stringify({
          workspace_id: payload.workspaceId,
          conversation_id: payload.conversationId,
          messages: payload.messages,
          mode: payload.mode || 'general',
          agent_id: payload.agentId,
          model: payload.model,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return {
          success: false,
          error: errData.detail || `AI service returned error status ${res.status}`,
        };
      }

      const data = await res.json();
      return {
        success: true,
        text: data.response?.text || '',
        sources: data.sources || [],
        mode: data.mode || payload.mode,
      };
    } catch (err: any) {
      return {
        success: false,
        error: `Failed to connect to Python AI Service: ${err.message}`,
      };
    }
  }

  async ingestDocument(payload: {
    documentId: string;
    workspaceId: string;
    filename: string;
    contentBase64?: string;
    contentText?: string;
    mimeType?: string;
    chunkSize?: number;
    chunkOverlap?: number;
  }): Promise<{ success: boolean; result?: any; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/rag/ingest`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AI-Service-Secret': this.secret,
        },
        body: JSON.stringify({
          document_id: payload.documentId,
          workspace_id: payload.workspaceId,
          filename: payload.filename,
          content_base64: payload.contentBase64,
          content_text: payload.contentText,
          mime_type: payload.mimeType,
          chunk_size: payload.chunkSize,
          chunk_overlap: payload.chunkOverlap,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return {
          success: false,
          error: errData.detail || `Vector ingest returned error ${res.status}`,
        };
      }

      const data = await res.json();
      return {
        success: true,
        result: data.result,
      };
    } catch (err: any) {
      return {
        success: false,
        error: `Failed to connect to RAG service: ${err.message}`,
      };
    }
  }

  async queryKnowledgeBase(payload: {
    workspaceId: string;
    query: string;
    topK?: number;
  }): Promise<{ success: boolean; results?: any[]; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/rag/query`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-AI-Service-Secret': this.secret,
        },
        body: JSON.stringify({
          workspace_id: payload.workspaceId,
          query: payload.query,
          top_k: payload.topK || 4,
        }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return {
          success: false,
          error: errData.detail || `Vector query error ${res.status}`,
        };
      }

      const data = await res.json();
      return {
        success: true,
        results: data.results || [],
      };
    } catch (err: any) {
      return {
        success: false,
        error: `Failed to query vector database: ${err.message}`,
      };
    }
  }

  async deleteDocumentVectors(
    workspaceId: string,
    documentId: string
  ): Promise<{ success: boolean; deleted?: boolean; error?: string }> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/v1/rag/documents/${encodeURIComponent(documentId)}?workspace_id=${encodeURIComponent(workspaceId)}`,
        {
          method: 'DELETE',
          headers: {
            'X-AI-Service-Secret': this.secret,
          },
        }
      );

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return {
          success: false,
          error: errData.detail || `Failed to delete vectors: status ${res.status}`,
        };
      }

      const data = await res.json();
      return {
        success: true,
        deleted: data.deleted,
      };
    } catch (err: any) {
      return {
        success: false,
        error: `Failed to connect to RAG vector store: ${err.message}`,
      };
    }
  }

  async inspectDocumentVectors(workspaceId: string, documentId: string): Promise<any> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/v1/rag/documents/${encodeURIComponent(documentId)}?workspace_id=${encodeURIComponent(workspaceId)}`,
        {
          headers: {
            'X-AI-Service-Secret': this.secret,
          },
        }
      );
      if (res.ok) {
        const data = await res.json();
        return data.data;
      }
      return null;
    } catch {
      return null;
    }
  }

  async getWorkspaceVectorStats(workspaceId: string): Promise<any> {
    try {
      const res = await fetch(
        `${this.baseUrl}/api/v1/rag/documents?workspace_id=${encodeURIComponent(workspaceId)}`,
        {
          headers: {
            'X-AI-Service-Secret': this.secret,
          },
        }
      );
      if (res.ok) {
        const data = await res.json();
        return data.data;
      }
      return null;
    } catch {
      return null;
    }
  }
}

export const aiServiceProxy = new AIServiceProxy();
