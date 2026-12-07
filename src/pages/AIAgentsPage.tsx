import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../api/client.ts';
import {
  Cpu,
  Bot,
  Layers,
  GitBranch,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Play,
  X,
  AlertCircle,
  FileText,
  Wrench,
  Activity as ActivityIcon,
  Square,
  Power,
  ChevronRight,
  BookOpen,
  Sparkles,
  Loader2,
  History,
  RotateCcw,
} from 'lucide-react';
import { Agent, AgentExecution } from '../types/index.ts';

const PIPELINE_STAGES = [
  { id: 'agent_planning_01', key: 'planner', label: 'Planner' },
  { id: 'agent_research_01', key: 'research', label: 'Research' },
  { id: 'agent_analyst_01', key: 'analyst', label: 'Data Analyst' },
  { id: 'agent_report_01', key: 'report', label: 'Report' },
  { id: 'agent_reviewer_01', key: 'reviewer', label: 'Reviewer' },
];

const SAMPLE_ORCHESTRATION_PROMPT =
  'Analyze the business report in our knowledge base, identify the best-performing product, calculate monthly revenue growth, and prepare an executive summary.';

export const AIAgentsPage: React.FC = () => {
  const { workspace } = useAuth();

  const [agents, setAgents] = useState<Agent[]>([]);
  const [executions, setExecutions] = useState<AgentExecution[]>([]);
  const [activeExecution, setActiveExecution] = useState<AgentExecution | null>(null);
  const [orchestrationPrompt, setOrchestrationPrompt] = useState('');
  const [isStartingRun, setIsStartingRun] = useState(false);
  const [orchestrationError, setOrchestrationError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'report' | 'timeline' | 'tools'>('report');

  // Single-agent task modal state
  const [selectedAgent, setSelectedAgent] = useState<Agent | null>(null);
  const [isDispatchModalOpen, setIsDispatchModalOpen] = useState(false);
  const [taskDescription, setTaskDescription] = useState('');
  const [dispatchResult, setDispatchResult] = useState<any | null>(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [isDispatching, setIsDispatching] = useState(false);

  const pollTimerRef = useRef<number | null>(null);

  const loadAgentsAndHistory = async () => {
    const [agentRes, execRes] = await Promise.all([
      api.listAgents(),
      workspace ? api.listExecutions(workspace.id) : Promise.resolve({ success: false, data: [] }),
    ]);

    if (agentRes.success && agentRes.data) {
      setAgents(agentRes.data);
    }

    if (execRes.success && execRes.data) {
      setExecutions(execRes.data);
      if (!activeExecution && execRes.data.length > 0) {
        setActiveExecution(execRes.data[0]);
      }
    }
  };

  useEffect(() => {
    loadAgentsAndHistory();
    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, [workspace?.id]);

  // Real-time polling while active execution is running
  useEffect(() => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    if (!activeExecution || !['running', 'queued'].includes(activeExecution.status)) {
      return;
    }

    const execId = activeExecution.executionId;
    pollTimerRef.current = window.setInterval(async () => {
      const res = await api.getExecution(execId);
      if (res.success && res.data) {
        const updated = res.data;
        setActiveExecution(updated);
        setExecutions((prev) =>
          prev.map((item) => (item.executionId === execId ? updated : item))
        );
        if (['completed', 'failed', 'cancelled'].includes(updated.status)) {
          if (pollTimerRef.current) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          const agentRes = await api.listAgents();
          if (agentRes.success && agentRes.data) {
            setAgents(agentRes.data);
          }
        }
      }
    }, 600);

    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [activeExecution?.executionId, activeExecution?.status]);

  const handleStartOrchestration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace || !orchestrationPrompt.trim() || isStartingRun) return;

    setIsStartingRun(true);
    setOrchestrationError(null);
    setActiveTab('report');

    const res = await api.startExecution({
      workspaceId: workspace.id,
      request: orchestrationPrompt.trim(),
      waitForCompletion: false,
    });

    setIsStartingRun(false);

    if (res.success && res.data) {
      const started = res.data;
      setActiveExecution(started);
      setExecutions((prev) => [started, ...prev]);
    } else {
      setOrchestrationError(res.error?.message || 'Failed to launch LangGraph orchestration.');
    }
  };

  const handleCancelExecution = async () => {
    if (!activeExecution) return;
    const res = await api.cancelExecution(activeExecution.executionId);
    if (res.success && res.data) {
      setActiveExecution(res.data);
      setExecutions((prev) =>
        prev.map((e) => (e.executionId === res.data!.executionId ? res.data! : e))
      );
    }
  };

  const handleResumeExecution = async () => {
    if (!activeExecution) return;
    setOrchestrationError(null);
    const res = await api.resumeExecution(activeExecution.executionId, false);
    if (res.success && res.data) {
      setActiveExecution(res.data);
      setExecutions((prev) =>
        prev.map((e) => (e.executionId === res.data!.executionId ? res.data! : e))
      );
    } else {
      setOrchestrationError(res.error?.message || 'Unable to resume execution from checkpoint.');
    }
  };

  const handleToggleAgent = async (agent: Agent) => {
    const nextEnabled = !(agent.enabled !== undefined ? agent.enabled : agent.status !== 'offline');
    const res = await api.toggleAgent(agent.agentId, nextEnabled);
    if (res.success && res.data) {
      setAgents((prev) => prev.map((a) => (a.agentId === agent.agentId ? res.data! : a)));
    }
  };

  const handleDispatchSingleTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAgent || !workspace || !taskDescription.trim()) return;

    setIsDispatching(true);
    setDispatchResult(null);
    setDispatchError(null);

    const res = await api.executeSingleAgent(selectedAgent.agentId, {
      workspaceId: workspace.id,
      description: taskDescription.trim(),
    });

    setIsDispatching(false);

    if (res.success && res.data) {
      setDispatchResult(res.data);
      const agentRes = await api.listAgents();
      if (agentRes.success && agentRes.data) {
        setAgents(agentRes.data);
      }
    } else {
      setDispatchError(res.error?.message || 'Failed to execute specialist task.');
    }
  };

  const getAgentIcon = (id: string) => {
    switch (id) {
      case 'agent_planning_01':
        return GitBranch;
      case 'agent_research_01':
        return Bot;
      case 'agent_analyst_01':
        return Layers;
      case 'agent_report_01':
        return FileText;
      case 'agent_reviewer_01':
        return ShieldCheck;
      default:
        return Cpu;
    }
  };

  const getNodeState = (stageId: string): 'running' | 'completed' | 'failed' | 'disabled' | 'pending' => {
    if (!activeExecution) return 'pending';
    if (
      activeExecution.enabledAgents?.length > 0 &&
      !activeExecution.enabledAgents.includes(stageId)
    ) {
      return 'disabled';
    }
    if (activeExecution.status === 'running' && activeExecution.currentAgent === stageId) {
      return 'running';
    }
    const acts = (activeExecution.activities || []).filter((a) => a.agentId === stageId);
    if (acts.some((a) => a.status === 'failed')) return 'failed';
    if (acts.some((a) => a.status === 'completed' || a.status === 'revision_requested')) {
      return 'completed';
    }
    return 'pending';
  };

  const renderMarkdown = (content: string) => {
    return content.split('\n').map((line, idx) => {
      const parts = line.split(/(\*\*.*?\*\*)/g).map((part, pIdx) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={pIdx} className="font-semibold text-slate-900">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return part;
      });

      if (line.startsWith('### ') || line.startsWith('## ')) {
        return (
          <h4 key={idx} className="font-bold text-slate-900 text-xs sm:text-sm mt-3 mb-1">
            {line.replace(/^#{2,3}\s+/, '')}
          </h4>
        );
      }
      if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
        return (
          <div key={idx} className="flex items-start gap-2 ml-2 my-0.5 text-xs text-slate-700">
            <span className="text-blue-600 font-bold">•</span>
            <span>{parts}</span>
          </div>
        );
      }
      if (!line.trim()) return <div key={idx} className="h-1.5" />;
      return (
        <p key={idx} className="text-xs text-slate-700 leading-relaxed">
          {parts}
        </p>
      );
    });
  };

  const activeAgentObj = agents.find((a) => a.agentId === activeExecution?.currentAgent);
  const enabledCount = agents.filter((a) => a.enabled !== false && a.status !== 'offline').length;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Multi-Agent Control Center
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            LangGraph stateful orchestration across Planner, Research, Data Analyst, Report, and Reviewer specialists
          </p>
        </div>

        <div className="text-xs text-slate-600 font-mono">
          LangGraph Orchestrator · {enabledCount}/{agents.length} Specialists Enabled
        </div>
      </div>

      {/* Orchestration Runner + Live Progression Pipeline */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 space-y-5">
          {/* Task Submission Card */}
          <div className="p-5 rounded-xl border border-slate-200 bg-white shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Launch Multi-Agent Orchestration
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Decomposes goals, queries workspace RAG, executes calculations, drafts & audits report
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setOrchestrationPrompt(SAMPLE_ORCHESTRATION_PROMPT)}
                className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 hover:underline"
              >
                Use Sample Business Report Prompt
              </button>
            </div>

            <form onSubmit={handleStartOrchestration} className="space-y-3">
              <textarea
                rows={3}
                value={orchestrationPrompt}
                onChange={(e) => setOrchestrationPrompt(e.target.value)}
                placeholder="Enter a complex business intelligence request (e.g. Analyze our Q3 report, identify best product, calculate monthly growth, and prepare executive summary)..."
                className="w-full p-3 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />

              {orchestrationError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{orchestrationError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] text-slate-500">
                  Workspace scoped · Deterministic math tools · Max loop protection
                </span>

                <div className="flex items-center gap-2">
                  {activeExecution && ['running', 'queued'].includes(activeExecution.status) && (
                    <button
                      type="button"
                      onClick={handleCancelExecution}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors"
                    >
                      <Square className="w-3.5 h-3.5" />
                      <span>Cancel Run</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={
                      isStartingRun ||
                      !orchestrationPrompt.trim() ||
                      Boolean(activeExecution && ['running', 'queued'].includes(activeExecution.status))
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-xs disabled:opacity-50"
                  >
                    {isStartingRun ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Starting...</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>Execute Multi-Agent Pipeline</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* Live Graph Progression & Results Panel */}
          {activeExecution ? (
            <div className="p-5 rounded-xl border border-slate-200 bg-white shadow-xs space-y-5">
              {/* Execution Status Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold text-slate-900">
                      {activeExecution.executionId}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded border capitalize ${
                        activeExecution.status === 'completed'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : activeExecution.status === 'running'
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : activeExecution.status === 'cancelled' || activeExecution.status === 'interrupted'
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-red-50 text-red-700 border-red-200'
                      }`}
                    >
                      {activeExecution.status}
                    </span>
                    {(activeExecution.status === 'interrupted' ||
                      (activeExecution.checkpointAvailable && activeExecution.status === 'failed')) && (
                      <button
                        type="button"
                        onClick={handleResumeExecution}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Resume from Checkpoint</span>
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                    {activeExecution.request}
                  </p>
                </div>

                <div className="text-right text-[11px] font-mono text-slate-500">
                  <div>Steps: {activeExecution.stepCount}</div>
                  <div>Tools: {activeExecution.toolCalls?.length || 0}</div>
                </div>
              </div>

              {/* Current Active Agent Indicator */}
              {activeExecution.status === 'running' && (
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 flex items-center gap-2.5 text-xs text-blue-900">
                  <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                  <div>
                    <span className="font-semibold">Current Agent:</span>{' '}
                    {activeAgentObj?.name || activeExecution.currentAgent || 'Orchestrating'}
                  </div>
                </div>
              )}

              {activeExecution.error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-center gap-2 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{activeExecution.error}</span>
                </div>
              )}

              {/* Agent Pipeline Progression Visualization */}
              <div>
                <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2.5">
                  LangGraph Agent Progression
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {PIPELINE_STAGES.map((stage, idx) => {
                    const nodeState = getNodeState(stage.id);
                    return (
                      <div
                        key={stage.id}
                        className={`p-2.5 rounded-lg border text-xs transition-all flex items-center justify-between gap-2 ${
                          nodeState === 'running'
                            ? 'bg-blue-50 border-blue-400 text-blue-900 shadow-xs'
                            : nodeState === 'completed'
                            ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                            : nodeState === 'failed'
                            ? 'bg-red-50 border-red-200 text-red-800'
                            : nodeState === 'disabled'
                            ? 'bg-slate-100 border-slate-200 text-slate-400'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[10px] font-mono opacity-75">0{idx + 1}</div>
                          <div className="font-semibold truncate">{stage.label}</div>
                        </div>
                        {nodeState === 'running' ? (
                          <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
                        ) : nodeState === 'completed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : nodeState === 'failed' ? (
                          <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 opacity-40 shrink-0" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Inspector Tabs */}
              <div className="border-b border-slate-200 flex items-center gap-4 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setActiveTab('report')}
                  className={`pb-2.5 border-b-2 transition-colors flex items-center gap-1.5 ${
                    activeTab === 'report'
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Plan & Final Result</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('timeline')}
                  className={`pb-2.5 border-b-2 transition-colors flex items-center gap-1.5 ${
                    activeTab === 'timeline'
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <ActivityIcon className="w-3.5 h-3.5" />
                  <span>Activity Timeline ({activeExecution.activities?.length || 0})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('tools')}
                  className={`pb-2.5 border-b-2 transition-colors flex items-center gap-1.5 ${
                    activeTab === 'tools'
                      ? 'border-blue-600 text-blue-600'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Tool Executions ({activeExecution.toolCalls?.length || 0})</span>
                </button>
              </div>

              {/* Tab Content */}
              {activeTab === 'report' && (
                <div className="space-y-4">
                  {/* Execution Plan Summary */}
                  {activeExecution.plan && (
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                      <div className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                        Planner Execution Plan ({activeExecution.plan.complexity || 'multi-step'})
                      </div>
                      <p className="text-xs text-slate-600">
                        {activeExecution.plan.objective_summary}
                      </p>
                      {activeExecution.plan.steps && activeExecution.plan.steps.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                          {activeExecution.plan.steps.map((s) => (
                            <div
                              key={s.step}
                              className="p-2 rounded bg-white border border-slate-200 text-[11px]"
                            >
                              <span className="font-mono font-bold text-blue-600">
                                #{s.step} {s.agent}
                              </span>
                              <div className="text-slate-700 mt-0.5">{s.action}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Reviewer Verification Summary */}
                  {activeExecution.reviewSummary && (
                    <div className="p-3.5 rounded-lg bg-teal-50/60 border border-teal-200 text-xs space-y-1">
                      <div className="flex items-center justify-between font-bold text-teal-900">
                        <span className="flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-teal-600" />
                          <span>
                            Reviewer Verification:{' '}
                            {activeExecution.reviewSummary.approved ? 'Approved' : 'Needs Revision'}
                          </span>
                        </span>
                        {activeExecution.reviewSummary.quality_score !== undefined && (
                          <span className="font-mono">
                            Score: {activeExecution.reviewSummary.quality_score}/100
                          </span>
                        )}
                      </div>
                      <p className="text-teal-800">{activeExecution.reviewSummary.feedback}</p>
                    </div>
                  )}

                  {/* Final Executive Report */}
                  {activeExecution.finalResponse ? (
                    <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-1">
                      <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                        Final Orchestrated Response
                      </div>
                      {renderMarkdown(activeExecution.finalResponse)}
                    </div>
                  ) : (
                    <div className="p-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                      {activeExecution.status === 'running'
                        ? 'Waiting for specialists to complete report compilation...'
                        : 'No final report produced.'}
                    </div>
                  )}

                  {/* Grounded Sources */}
                  {activeExecution.sources && activeExecution.sources.length > 0 && (
                    <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 space-y-2">
                      <div className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5 text-teal-600" />
                        <span>Grounded Document References ({activeExecution.sources.length})</span>
                      </div>
                      <div className="space-y-1.5">
                        {activeExecution.sources.map((src, i) => (
                          <div
                            key={i}
                            className="p-2 rounded bg-white border border-slate-200 text-[11px]"
                          >
                            <div className="flex items-center justify-between font-semibold text-slate-800">
                              <span>
                                {src.filename || 'Document'}{' '}
                                {src.pageNumber ? `(Page ${src.pageNumber})` : ''}
                              </span>
                              {src.relevanceScore !== undefined && (
                                <span className="font-mono text-teal-700">
                                  {src.relevanceScore}% match
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-slate-600 font-mono text-[10px] line-clamp-2">
                              {src.excerpt}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'timeline' && (
                <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                  {(activeExecution.activities || []).length > 0 ? (
                    activeExecution.activities.map((act, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg border border-slate-200 bg-slate-50/60 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{act.agentName}</span>
                            <span className="font-mono text-[10px] text-slate-500">
                              {act.action}
                            </span>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.2 rounded ${
                                act.status === 'completed'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : act.status === 'running'
                                  ? 'bg-blue-100 text-blue-800'
                                  : act.status === 'failed'
                                  ? 'bg-red-100 text-red-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {act.status}
                            </span>
                          </div>
                          <p className="text-slate-600">{act.summary}</p>
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {act.timestamp ? new Date(act.timestamp).toLocaleTimeString() : ''}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-xs text-slate-400 text-center py-6">
                      No intermediate activities recorded yet.
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'tools' && (
                <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
                  {(activeExecution.toolCalls || []).length > 0 ? (
                    activeExecution.toolCalls.map((call, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 text-xs space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Wrench className="w-3.5 h-3.5 text-blue-600" />
                            <span className="font-mono font-bold text-slate-900">
                              {call.toolName}
                            </span>
                            {call.agentId && (
                              <span className="text-[10px] text-slate-500 font-mono">
                                by {call.agentId}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 font-mono text-[10px]">
                            <span className="text-slate-500">{call.durationMs} ms</span>
                            <span
                              className={
                                call.status === 'completed'
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-red-700 font-semibold'
                              }
                            >
                              {call.status}
                            </span>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[10px] font-mono">
                          <div className="p-2 rounded bg-white border border-slate-200 overflow-x-auto">
                            <div className="text-slate-400 mb-1">ARGS</div>
                            <pre className="whitespace-pre-wrap break-all text-slate-700">
                              {JSON.stringify(call.args, null, 2)}
                            </pre>
                          </div>
                          <div className="p-2 rounded bg-white border border-slate-200 overflow-x-auto max-h-40 overflow-y-auto">
                            <div className="text-slate-400 mb-1">OUTPUT</div>
                            <pre className="whitespace-pre-wrap break-all text-slate-700">
                              {JSON.stringify(call.result, null, 2)}
                            </pre>
                          </div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-xs text-slate-400 text-center py-6">
                      No tool calls executed yet.
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="p-8 rounded-xl border border-dashed border-slate-300 bg-white text-center space-y-2">
              <GitBranch className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-800">
                No Orchestration Execution Selected
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Submit a business objective above to watch Planner, Research, Data Analyst, Report, and Reviewer collaborate in real time.
              </p>
            </div>
          )}
        </div>

        {/* Execution History Sidebar */}
        <div className="xl:col-span-4">
          <div className="p-5 rounded-xl border border-slate-200 bg-white shadow-xs space-y-3">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-slate-600" />
                <h2 className="text-sm font-bold text-slate-900">Execution History</h2>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {executions.length} runs
              </span>
            </div>

            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {executions.length > 0 ? (
                executions.map((exec) => {
                  const isSelected = activeExecution?.executionId === exec.executionId;
                  return (
                    <button
                      key={exec.executionId}
                      type="button"
                      onClick={() => setActiveExecution(exec)}
                      className={`w-full text-left p-3 rounded-lg border transition-all ${
                        isSelected
                          ? 'bg-blue-50/70 border-blue-300 shadow-2xs'
                          : 'bg-slate-50/60 border-slate-200 hover:bg-slate-100/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold text-slate-800">
                          {exec.executionId}
                        </span>
                        <span
                          className={`text-[10px] font-semibold capitalize ${
                            exec.status === 'completed'
                              ? 'text-emerald-700'
                              : exec.status === 'running'
                              ? 'text-blue-700'
                              : exec.status === 'cancelled' || exec.status === 'interrupted'
                              ? 'text-amber-700'
                              : 'text-red-700'
                          }`}
                        >
                          {exec.status}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 line-clamp-2">{exec.request}</p>
                      <div className="mt-2 flex items-center justify-between text-[10px] font-mono text-slate-400">
                        <span>{exec.toolCalls?.length || 0} tools</span>
                        <span className="flex items-center gap-0.5">
                          {new Date(exec.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                          <ChevronRight className="w-3 h-3" />
                        </span>
                      </div>
                    </button>
                  );
                })
              ) : (
                <div className="py-10 text-center text-xs text-slate-400">
                  No orchestrated executions saved yet in this workspace.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Specialist Agents Registry Grid */}
      <div className="pt-2 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Specialist Agents Registry</h2>
          <span className="text-xs text-slate-500">
            Toggle availability to customize which specialists LangGraph may invoke
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-5">
          {agents.map((agent) => {
            const Icon = getAgentIcon(agent.agentId);
            const isEnabled = agent.enabled !== undefined ? agent.enabled : agent.status !== 'offline';

            return (
              <div
                key={agent.agentId}
                className={`p-5 rounded-xl border bg-white shadow-xs flex flex-col justify-between transition-opacity ${
                  isEnabled ? 'border-slate-200' : 'border-slate-200 opacity-75'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold shrink-0 ${
                          isEnabled ? 'bg-blue-50 text-blue-600' : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">{agent.name}</h3>
                        <div className="text-[11px] text-teal-700 font-medium">{agent.role}</div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleToggleAgent(agent)}
                      aria-label={`${isEnabled ? 'Disable' : 'Enable'} ${agent.name}`}
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-md border transition-colors ${
                        isEnabled
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      <Power className="w-3 h-3" />
                      <span>{isEnabled ? 'Enabled' : 'Disabled'}</span>
                    </button>
                  </div>

                  <p className="mt-3 text-xs text-slate-600 leading-relaxed">{agent.description}</p>

                  <div className="mt-4 pt-3 border-t border-slate-100">
                    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Capabilities
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600 font-medium">
                      {agent.capabilities.map((cap, i) => (
                        <React.Fragment key={cap}>
                          <span>{cap.replace(/_/g, ' ')}</span>
                          {i < agent.capabilities.length - 1 && (
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500">
                    <div>
                      <span className="text-slate-400">Tasks:</span>{' '}
                      <span className="font-semibold text-slate-800">
                        {agent.metrics.tasksCompleted}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">Success:</span>{' '}
                      <span className="font-semibold text-slate-800">
                        {agent.metrics.successRate}%
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!isEnabled}
                    onClick={() => {
                      setSelectedAgent(agent);
                      setDispatchResult(null);
                      setDispatchError(null);
                      setTaskDescription('');
                      setIsDispatchModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors disabled:opacity-40"
                  >
                    <Play className="w-3 h-3" />
                    <span>Run Task</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Single-Agent Real Execution Modal */}
      {isDispatchModalOpen && selectedAgent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                  <Play className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Execute Task on {selectedAgent.name}
                  </h3>
                  <p className="text-[11px] text-slate-500">{selectedAgent.role}</p>
                </div>
              </div>
              <button
                onClick={() => setIsDispatchModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {dispatchResult ? (
              <div className="mt-4 space-y-3">
                <div className="p-3.5 rounded-xl bg-teal-50 border border-teal-200 text-teal-900 text-xs">
                  <div className="font-bold flex items-center gap-1.5 mb-1">
                    <CheckCircle2 className="w-4 h-4 text-teal-600" />
                    <span>Agent Execution Status: {dispatchResult.status}</span>
                  </div>
                  <pre className="mt-2 p-2.5 rounded bg-white border border-teal-100 text-[11px] font-mono overflow-x-auto max-h-64 overflow-y-auto whitespace-pre-wrap">
                    {JSON.stringify(dispatchResult.output, null, 2)}
                  </pre>
                </div>
                <div className="flex justify-end">
                  <button
                    onClick={() => setIsDispatchModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleDispatchSingleTask} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Task Description
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={taskDescription}
                    onChange={(e) => setTaskDescription(e.target.value)}
                    placeholder={`Assign a direct task to ${selectedAgent.name}...`}
                    className="w-full p-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                {dispatchError && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {dispatchError}
                  </div>
                )}

                <div className="pt-2 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setIsDispatchModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isDispatching || !taskDescription.trim()}
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs disabled:opacity-50"
                  >
                    {isDispatching ? 'Executing via Gemini...' : 'Run Specialist Agent'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
