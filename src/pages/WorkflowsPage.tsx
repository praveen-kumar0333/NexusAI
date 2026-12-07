import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../api/client.ts';
import {
  Workflow as WorkflowIcon,
  Plus,
  Play,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  AlertCircle,
  X,
  Pause,
  RotateCcw,
  Square,
  Copy,
  Edit3,
  Trash2,
  CalendarClock,
  ArrowUp,
  ArrowDown,
  GitBranch,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import {
  Workflow,
  WorkflowStage,
  WorkflowStepType,
  WorkflowExecutionRecord,
  ScheduledJob,
} from '../types/index.ts';

interface DraftStage {
  id: string;
  name: string;
  stepType: WorkflowStepType;
  agentId: string;
  description: string;
  requiresApproval: boolean;
  maxRetries: number;
  prompt: string;
  conditionField: string;
  conditionOperator: 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'neq' | 'contains' | 'truthy';
  conditionValue: string;
  trueNextStageId: string;
  falseNextStageId: string;
}

const STEP_TYPE_OPTIONS: Array<{ value: WorkflowStepType; label: string; defaultAgent: string }> = [
  { value: 'rag_retrieval', label: 'RAG Knowledge Retrieval', defaultAgent: 'agent_research_01' },
  { value: 'agent_task', label: 'Specialist Agent Task', defaultAgent: 'agent_planning_01' },
  { value: 'data_analysis', label: 'Data Analysis & Math', defaultAgent: 'agent_analyst_01' },
  { value: 'report_generation', label: 'Executive Report Synthesis', defaultAgent: 'agent_report_01' },
  { value: 'condition', label: 'Conditional Branch', defaultAgent: 'agent_planning_01' },
  { value: 'human_approval', label: 'Human Approval Gate', defaultAgent: 'human_reviewer' },
];

const AGENT_OPTIONS = [
  { id: 'agent_planning_01', label: 'Planning Agent' },
  { id: 'agent_research_01', label: 'Research Agent' },
  { id: 'agent_analyst_01', label: 'Data Analyst Agent' },
  { id: 'agent_report_01', label: 'Report Agent' },
  { id: 'agent_reviewer_01', label: 'Reviewer Agent' },
  { id: 'human_reviewer', label: 'Human Reviewer' },
];

function createEmptyStage(idx: number, stepType: WorkflowStepType = 'agent_task'): DraftStage {
  const meta = STEP_TYPE_OPTIONS.find((s) => s.value === stepType) || STEP_TYPE_OPTIONS[1];
  return {
    id: `stage_${idx}_${Date.now().toString(36)}`,
    name: meta.label,
    stepType,
    agentId: meta.defaultAgent,
    description: `Execute ${meta.label.toLowerCase()}.`,
    requiresApproval: stepType === 'human_approval',
    maxRetries: stepType === 'human_approval' ? 0 : 1,
    prompt: '',
    conditionField: 'sourcesCount',
    conditionOperator: 'gte',
    conditionValue: '1',
    trueNextStageId: '',
    falseNextStageId: '',
  };
}

function defaultMonthlyTemplate(): DraftStage[] {
  const ts = Date.now().toString(36);
  return [
    {
      id: `stage_rag_${ts}`,
      name: 'Retrieve Monthly Documents',
      stepType: 'rag_retrieval',
      agentId: 'agent_research_01',
      description: 'Search workspace knowledge base for financial and product performance evidence.',
      requiresApproval: false,
      maxRetries: 1,
      prompt: 'revenue growth products monthly financial report',
      conditionField: 'sourcesCount',
      conditionOperator: 'gte',
      conditionValue: '1',
      trueNextStageId: '',
      falseNextStageId: '',
    },
    {
      id: `stage_analyst_${ts}`,
      name: 'Calculate Growth & Metrics',
      stepType: 'data_analysis',
      agentId: 'agent_analyst_01',
      description: 'Compute monthly revenue comparisons, deltas, and product rankings.',
      requiresApproval: false,
      maxRetries: 1,
      prompt: 'Calculate monthly revenue growth, top products, and operating margins from retrieved documents.',
      conditionField: 'sourcesCount',
      conditionOperator: 'gte',
      conditionValue: '1',
      trueNextStageId: '',
      falseNextStageId: '',
    },
    {
      id: `stage_report_${ts}`,
      name: 'Synthesize Executive BI Report',
      stepType: 'report_generation',
      agentId: 'agent_report_01',
      description: 'Compile executive summary, structured metrics, recommendations, and source citations.',
      requiresApproval: false,
      maxRetries: 1,
      prompt: 'Generate a board-ready Monthly Business Intelligence Report with metrics and recommendations.',
      conditionField: 'sourcesCount',
      conditionOperator: 'gte',
      conditionValue: '1',
      trueNextStageId: '',
      falseNextStageId: '',
    },
    {
      id: `stage_approval_${ts}`,
      name: 'Executive Approval Gate',
      stepType: 'human_approval',
      agentId: 'human_reviewer',
      description: 'Pause for human review before publishing the executive report to Reports.',
      requiresApproval: true,
      maxRetries: 0,
      prompt: '',
      conditionField: 'sourcesCount',
      conditionOperator: 'gte',
      conditionValue: '1',
      trueNextStageId: '',
      falseNextStageId: '',
    },
  ];
}

function mapStageToDraft(s: WorkflowStage, idx: number): DraftStage {
  return {
    id: s.id || `stage_${idx + 1}`,
    name: s.name,
    stepType: s.stepType || (s.requiresApproval ? 'human_approval' : 'agent_task'),
    agentId: s.agentId || 'agent_research_01',
    description: s.description || '',
    requiresApproval: Boolean(s.requiresApproval || s.stepType === 'human_approval'),
    maxRetries: s.retryPolicy?.maxRetries ?? 1,
    prompt: s.config?.prompt || s.config?.query || '',
    conditionField: s.condition?.field || 'sourcesCount',
    conditionOperator: s.condition?.operator || 'gte',
    conditionValue: String(s.condition?.value ?? '1'),
    trueNextStageId: s.condition?.trueNextStageId || '',
    falseNextStageId: s.condition?.falseNextStageId || '',
  };
}

export const WorkflowsPage: React.FC = () => {
  const { workspace, refreshWorkspace } = useAuth();
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [executions, setExecutions] = useState<WorkflowExecutionRecord[]>([]);
  const [scheduledJobs, setScheduledJobs] = useState<ScheduledJob[]>([]);
  const [activeTab, setActiveTab] = useState<'workflows' | 'schedules'>('workflows');
  const [isLoading, setIsLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);

  // Selected Workflow & Live Execution
  const [selectedWf, setSelectedWf] = useState<Workflow | null>(null);
  const [activeExecution, setActiveExecution] = useState<WorkflowExecutionRecord | null>(null);
  const [runPrompt, setRunPrompt] = useState('');
  const [isRunningAction, setIsRunningAction] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Builder Modal (Create & Edit)
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [editingWfId, setEditingWfId] = useState<string | null>(null);
  const [wfName, setWfName] = useState('');
  const [wfDesc, setWfDesc] = useState('');
  const [wfStatus, setWfStatus] = useState<'active' | 'draft' | 'paused'>('active');
  const [triggerType, setTriggerType] = useState<
    'manual' | 'scheduled' | 'document_uploaded' | 'user_request' | 'webhook'
  >('manual');
  const [scheduleRunAt, setScheduleRunAt] = useState('');
  const [scheduleTimezone, setScheduleTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  );
  const [scheduleRecurrence, setScheduleRecurrence] = useState<
    'once' | 'daily' | 'weekly' | 'monthly'
  >('once');
  const [docFilenameFilter, setDocFilenameFilter] = useState('');
  const [userReqPattern, setUserReqPattern] = useState('');
  const [draftStages, setDraftStages] = useState<DraftStage[]>(defaultMonthlyTemplate);
  const [isSavingBuilder, setIsSavingBuilder] = useState(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);

  const loadAll = async (preferredWfId?: string) => {
    if (!workspace) return;
    setIsLoading(true);
    const [wfRes, jobsRes] = await Promise.all([
      api.listWorkflows(workspace.id),
      api.listScheduledJobs(workspace.id),
    ]);
    setIsLoading(false);

    if (wfRes.success && wfRes.data) {
      setWorkflows(wfRes.data);
      const targetId = preferredWfId || selectedWf?.id;
      const nextWf =
        (targetId ? wfRes.data.find((w) => w.id === targetId) : null) || wfRes.data[0] || null;
      setSelectedWf(nextWf);
    }
    if (jobsRes.success && jobsRes.data) {
      setScheduledJobs(jobsRes.data);
    }
  };

  const loadExecutionsForWorkflow = async (workflowId: string) => {
    if (!workspace) return;
    const res = await api.listWorkflowExecutions(workspace.id, workflowId);
    if (res.success && res.data) {
      setExecutions(res.data);
      setActiveExecution((prev) => {
        if (prev && prev.workflowId === workflowId) {
          const matched = res.data!.find((r) => r.executionId === prev.executionId);
          return matched || res.data![0] || null;
        }
        return res.data![0] || null;
      });
    }
  };

  useEffect(() => {
    loadAll();
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, [workspace?.id]);

  useEffect(() => {
    if (selectedWf?.id) {
      loadExecutionsForWorkflow(selectedWf.id);
    } else {
      setExecutions([]);
      setActiveExecution(null);
    }
  }, [selectedWf?.id]);

  // Live poll active execution while running/queued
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
      const res = await api.getWorkflowExecution(execId);
      if (res.success && res.data) {
        const updated = res.data;
        setActiveExecution(updated);
        setExecutions((prev) =>
          prev.map((e) => (e.executionId === execId ? updated : e))
        );
        if (!['running', 'queued'].includes(updated.status)) {
          if (pollTimerRef.current) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          loadAll(updated.workflowId);
          refreshWorkspace();
        }
      }
    }, 800);

    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [activeExecution?.executionId, activeExecution?.status]);

  const openCreateBuilder = () => {
    setEditingWfId(null);
    setWfName('');
    setWfDesc('');
    setWfStatus('active');
    setTriggerType('manual');
    setScheduleRunAt('');
    setScheduleTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    setScheduleRecurrence('once');
    setDocFilenameFilter('');
    setUserReqPattern('');
    setDraftStages(defaultMonthlyTemplate());
    setBuilderError(null);
    setIsBuilderOpen(true);
  };

  const openEditBuilder = (wf: Workflow) => {
    setEditingWfId(wf.id);
    setWfName(wf.name);
    setWfDesc(wf.description);
    setWfStatus(wf.status === 'paused' ? 'paused' : wf.status === 'draft' ? 'draft' : 'active');
    setTriggerType(wf.triggerType || 'manual');
    const sched = wf.triggerConfig?.schedule;
    if (sched?.runAt) {
      const dt = new Date(sched.runAt);
      if (!Number.isNaN(dt.getTime())) {
        const localIso = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 16);
        setScheduleRunAt(localIso);
      } else {
        setScheduleRunAt('');
      }
    } else {
      setScheduleRunAt('');
    }
    setScheduleTimezone(sched?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    setScheduleRecurrence(sched?.recurrence || 'once');
    setDocFilenameFilter(wf.triggerConfig?.documentFilter?.filenameContains || '');
    setUserReqPattern(wf.triggerConfig?.userRequestPattern || '');
    setDraftStages(
      wf.stages.length > 0 ? wf.stages.map(mapStageToDraft) : defaultMonthlyTemplate()
    );
    setBuilderError(null);
    setIsBuilderOpen(true);
  };

  const handleSaveWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspace) return;

    if (!wfName.trim()) {
      setBuilderError('Workflow name is required.');
      return;
    }
    if (draftStages.length === 0) {
      setBuilderError('Add at least one workflow stage.');
      return;
    }
    if (triggerType === 'scheduled' && !scheduleRunAt) {
      setBuilderError('Scheduled trigger requires a run date and time.');
      return;
    }

    setBuilderError(null);
    setIsSavingBuilder(true);

    const triggerConfig: Record<string, any> = {};
    if (triggerType === 'scheduled') {
      triggerConfig.schedule = {
        enabled: true,
        runAt: new Date(scheduleRunAt).toISOString(),
        recurrence: scheduleRecurrence,
        timezone: scheduleTimezone.trim() || 'UTC',
      };
    } else if (triggerType === 'document_uploaded') {
      triggerConfig.documentFilter = {
        filenameContains: docFilenameFilter.trim(),
      };
    } else if (triggerType === 'user_request') {
      triggerConfig.userRequestPattern = userReqPattern.trim();
    }

    const stagesPayload = draftStages.map((s, idx) => ({
      id: s.id,
      name: s.name.trim() || `Step ${idx + 1}`,
      stepType: s.stepType,
      agentId: s.agentId,
      order: idx + 1,
      description: s.description.trim(),
      requiresApproval: s.stepType === 'human_approval' || s.requiresApproval,
      retryPolicy: { maxRetries: s.maxRetries, backoffMs: 600 },
      config:
        s.stepType === 'rag_retrieval'
          ? { query: s.prompt.trim() || undefined, topK: 6 }
          : { prompt: s.prompt.trim() || undefined },
      condition:
        s.stepType === 'condition'
          ? {
              field: s.conditionField,
              operator: s.conditionOperator,
              value: s.conditionValue,
              trueNextStageId: s.trueNextStageId || undefined,
              falseNextStageId: s.falseNextStageId || undefined,
            }
          : undefined,
    }));

    const res = editingWfId
      ? await api.updateWorkflow(editingWfId, {
          name: wfName.trim(),
          description: wfDesc.trim() || 'Autonomous business intelligence workflow.',
          triggerType,
          triggerConfig,
          status: wfStatus,
          stages: stagesPayload,
        })
      : await api.createWorkflow({
          workspaceId: workspace.id,
          name: wfName.trim(),
          description: wfDesc.trim() || 'Autonomous business intelligence workflow.',
          triggerType,
          triggerConfig,
          status: wfStatus,
          stages: stagesPayload,
        });

    setIsSavingBuilder(false);

    if (res.success && res.data) {
      setIsBuilderOpen(false);
      await loadAll(res.data.id);
      refreshWorkspace();
    } else {
      setBuilderError(res.error?.message || 'Failed to save workflow.');
    }
  };

  const handleDuplicate = async (id: string) => {
    setPageError(null);
    const res = await api.duplicateWorkflow(id);
    if (res.success && res.data) {
      await loadAll(res.data.id);
      refreshWorkspace();
    } else {
      setPageError(res.error?.message || 'Failed to duplicate workflow.');
    }
  };

  const handleDelete = async (id: string) => {
    setPageError(null);
    const res = await api.deleteWorkflow(id);
    setConfirmDeleteId(null);
    if (res.success) {
      if (selectedWf?.id === id) setSelectedWf(null);
      await loadAll();
      refreshWorkspace();
    } else {
      setPageError(res.error?.message || 'Failed to delete workflow.');
    }
  };

  const handleExecute = async (id: string) => {
    setPageError(null);
    setIsRunningAction(true);
    const triggerCtx = runPrompt.trim()
      ? { request: runPrompt.trim(), query: runPrompt.trim() }
      : undefined;
    const res = await api.executeWorkflow(id, triggerCtx);
    setIsRunningAction(false);

    if (res.success && res.data) {
      setSelectedWf(res.data.workflow);
      setWorkflows((prev) => prev.map((w) => (w.id === id ? res.data!.workflow : w)));
      setActiveExecution(res.data.execution);
      setExecutions((prev) => [res.data!.execution, ...prev]);
      refreshWorkspace();
    } else {
      setPageError(res.error?.message || 'Failed to start workflow execution.');
    }
  };

  const handleExecutionControl = async (action: 'pause' | 'resume' | 'retry' | 'cancel') => {
    if (!activeExecution) return;
    setPageError(null);
    setIsRunningAction(true);
    const execId = activeExecution.executionId;
    const res =
      action === 'pause'
        ? await api.pauseWorkflowExecution(execId)
        : action === 'resume'
        ? await api.resumeWorkflowExecution(execId)
        : action === 'retry'
        ? await api.retryWorkflowExecution(execId)
        : await api.cancelWorkflowExecution(execId);
    setIsRunningAction(false);

    if (res.success && res.data) {
      setActiveExecution(res.data);
      setExecutions((prev) => prev.map((e) => (e.executionId === execId ? res.data! : e)));
      loadAll(res.data.workflowId);
    } else {
      setPageError(res.error?.message || `Failed to ${action} execution.`);
    }
  };

  const handleApproveInline = async (workflowId: string, stageId: string) => {
    setPageError(null);
    const res = await api.approveStage(workflowId, stageId, 'Approved from Workflows Pipeline');
    if (res.success && res.data) {
      setSelectedWf(res.data);
      setWorkflows((prev) => prev.map((w) => (w.id === workflowId ? res.data! : w)));
      await loadExecutionsForWorkflow(workflowId);
      refreshWorkspace();
    } else {
      setPageError(res.error?.message || 'Failed to approve stage.');
    }
  };

  const moveDraftStage = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= draftStages.length) return;
    const copy = [...draftStages];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    setDraftStages(copy);
  };

  const updateDraftStage = (idx: number, patch: Partial<DraftStage>) => {
    setDraftStages((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, ...patch } : s))
    );
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Workflow Automation & Governance
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-slate-500">
            Visual multi-step pipelines, scheduled triggers, conditional branches, and human approval gates
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateBuilder}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-xs self-start whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Create Workflow</span>
        </button>
      </div>

      {/* View Switch Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('workflows')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'workflows'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Workflows ({workflows.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('schedules')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'schedules'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Scheduled Jobs ({scheduledJobs.length})
        </button>
      </div>

      {pageError && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{pageError}</span>
        </div>
      )}

      {activeTab === 'schedules' ? (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {scheduledJobs.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                    <th className="py-3 px-4">Workflow</th>
                    <th className="py-3 px-4">Scheduled For</th>
                    <th className="py-3 px-4">Timezone</th>
                    <th className="py-3 px-4">Recurrence</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Execution / Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scheduledJobs.map((job) => (
                    <tr key={job.jobId} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        {job.workflowName}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                        {new Date(job.scheduledFor).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">{job.timezone}</td>
                      <td className="py-3 px-4 capitalize text-slate-700">{job.recurrence}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold capitalize ${
                            job.status === 'completed'
                              ? 'text-emerald-700'
                              : job.status === 'failed'
                              ? 'text-red-700'
                              : job.status === 'running'
                              ? 'text-blue-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {job.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                        {job.lastError ? (
                          <span className="text-red-600">{job.lastError}</span>
                        ) : (
                          job.executionId || 'Pending dispatch'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-14 text-center px-4">
              <CalendarClock className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <div className="text-sm font-bold text-slate-800">No scheduled jobs yet</div>
              <p className="text-xs text-slate-500 mt-1">
                Create or edit a workflow with a Scheduled trigger to register persistent MongoDB jobs.
              </p>
            </div>
          )}
        </div>
      ) : isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="space-y-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-32 rounded-xl border border-slate-200 bg-white animate-pulse" />
            ))}
          </div>
          <div className="lg:col-span-2 h-96 rounded-xl border border-slate-200 bg-white animate-pulse" />
        </div>
      ) : workflows.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Workflow List */}
          <div className="lg:col-span-4 space-y-3">
            {workflows.map((wf) => {
              const isSelected = selectedWf?.id === wf.id;
              const hasPendingApproval = wf.stages.some((s) => s.status === 'waiting_approval');
              const isConfirmingDelete = confirmDeleteId === wf.id;

              return (
                <div
                  key={wf.id}
                  onClick={() => setSelectedWf(wf)}
                  className={`p-4 rounded-xl border cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-blue-500 bg-white ring-1 ring-blue-500/15'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-bold text-slate-900 truncate">{wf.name}</h3>
                    <span
                      className={`text-[11px] font-semibold capitalize shrink-0 ${
                        wf.status === 'completed'
                          ? 'text-emerald-700'
                          : wf.status === 'paused'
                          ? 'text-amber-700'
                          : wf.status === 'active'
                          ? 'text-blue-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {wf.status}
                    </span>
                  </div>

                  <p className="mt-1 text-xs text-slate-500 line-clamp-2">{wf.description}</p>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-mono tabular-nums">
                      {wf.stages.length} steps · {wf.triggerType.replace(/_/g, ' ')}
                    </span>
                    {hasPendingApproval && (
                      <span className="text-amber-700 font-semibold flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Approval needed</span>
                      </span>
                    )}
                  </div>

                  <div
                    className="mt-2.5 flex items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => openEditBuilder(wf)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(wf.id)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                    >
                      <Copy className="w-3 h-3" />
                      <span>Duplicate</span>
                    </button>
                    {isConfirmingDelete ? (
                      <div className="ml-auto flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDelete(wf.id)}
                          className="px-2 py-1 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-[11px] text-slate-600 hover:bg-slate-100 rounded-md"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(wf.id)}
                        className="ml-auto inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-red-600 hover:bg-red-50 rounded-md"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Pipeline & Execution Inspector */}
          <div className="lg:col-span-8">
            {selectedWf && (
              <div className="p-6 rounded-xl border border-slate-200 bg-white space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 pb-4 border-b border-slate-200">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">{selectedWf.name}</h2>
                    <p className="text-xs text-slate-500 mt-0.5">{selectedWf.description}</p>
                    <div className="text-[11px] text-slate-500 font-mono mt-1.5">
                      Trigger: {selectedWf.triggerType.replace(/_/g, ' ')}
                      {selectedWf.triggerType === 'scheduled' &&
                        selectedWf.triggerConfig?.schedule?.nextRunAt &&
                        ` · Next run ${new Date(selectedWf.triggerConfig.schedule.nextRunAt).toLocaleString()} (${selectedWf.triggerConfig.schedule.timezone})`}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditBuilder(selectedWf)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit Steps</span>
                    </button>
                    <button
                      type="button"
                      disabled={isRunningAction}
                      onClick={() => handleExecute(selectedWf.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors shadow-xs disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {isRunningAction ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>Run Pipeline</span>
                    </button>
                  </div>
                </div>

                {/* Optional Run Directive Input */}
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={runPrompt}
                    onChange={(e) => setRunPrompt(e.target.value)}
                    placeholder="Optional focus prompt or report request for this run..."
                    className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                {/* Live Execution Control Bar */}
                {activeExecution && (
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-slate-900 font-mono">
                          {activeExecution.executionId} ·{' '}
                          <span
                            className={`capitalize ${
                              activeExecution.status === 'completed'
                                ? 'text-emerald-700'
                                : activeExecution.status === 'waiting_approval' ||
                                  activeExecution.status === 'paused'
                                ? 'text-amber-700'
                                : activeExecution.status === 'failed' ||
                                  activeExecution.status === 'interrupted'
                                ? 'text-red-700'
                                : 'text-blue-700'
                            }`}
                          >
                            {activeExecution.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                          Triggered by {activeExecution.triggeredBy} · Started{' '}
                          {new Date(activeExecution.startedAt).toLocaleString()}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {['running', 'queued'].includes(activeExecution.status) && (
                          <button
                            type="button"
                            onClick={() => handleExecutionControl('pause')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg whitespace-nowrap shrink-0"
                          >
                            <Pause className="w-3.5 h-3.5" />
                            <span>Pause</span>
                          </button>
                        )}
                        {activeExecution.status === 'paused' && (
                          <button
                            type="button"
                            onClick={() => handleExecutionControl('resume')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Resume</span>
                          </button>
                        )}
                        {['failed', 'interrupted'].includes(activeExecution.status) && (
                          <button
                            type="button"
                            onClick={() => handleExecutionControl('retry')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Retry</span>
                          </button>
                        )}
                        {['running', 'queued', 'paused', 'waiting_approval'].includes(
                          activeExecution.status
                        ) && (
                          <button
                            type="button"
                            onClick={() => handleExecutionControl('cancel')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg whitespace-nowrap shrink-0"
                          >
                            <Square className="w-3.5 h-3.5" />
                            <span>Cancel</span>
                          </button>
                        )}
                        {activeExecution.status === 'waiting_approval' && (
                          <Link
                            to="/app/approvals"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg whitespace-nowrap shrink-0"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Review in Approval Center</span>
                          </Link>
                        )}
                        {activeExecution.generatedReportId && (
                          <Link
                            to="/app/reports"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg whitespace-nowrap shrink-0"
                          >
                            <span>View Saved Report</span>
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                        )}
                      </div>
                    </div>

                    {activeExecution.error && (
                      <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                        {activeExecution.error}
                      </div>
                    )}
                  </div>
                )}

                {/* Pipeline Stages Sequence */}
                <div className="space-y-3">
                  <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Pipeline Steps ({selectedWf.stages.length})
                  </div>

                  {selectedWf.stages.map((stage, idx) => {
                    const liveStep = activeExecution?.stepStates?.find(
                      (s) => s.stageId === stage.id
                    );
                    const effectiveStatus = liveStep?.status || stage.status;
                    const isWaitingApproval = effectiveStatus === 'waiting_approval';
                    const isCompleted = effectiveStatus === 'completed';
                    const isFailed = effectiveStatus === 'failed';
                    const isRunning =
                      effectiveStatus === 'running' || effectiveStatus === 'in_progress';

                    return (
                      <div
                        key={stage.id}
                        className={`p-4 rounded-xl border transition-colors ${
                          isWaitingApproval
                            ? 'border-amber-300 bg-amber-50/40'
                            : isCompleted
                            ? 'border-emerald-200 bg-emerald-50/20'
                            : isFailed
                            ? 'border-red-200 bg-red-50/40'
                            : isRunning
                            ? 'border-blue-300 bg-blue-50/40'
                            : 'border-slate-200 bg-slate-50/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex items-start gap-3 min-w-0">
                            <div
                              className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 font-mono tabular-nums ${
                                isCompleted
                                  ? 'bg-emerald-600 text-white'
                                  : isWaitingApproval
                                  ? 'bg-amber-500 text-white'
                                  : isFailed
                                  ? 'bg-red-600 text-white'
                                  : isRunning
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {idx + 1}
                            </div>
                            <div className="min-w-0">
                              <h4 className="text-xs font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                                <span>{stage.name}</span>
                                <span className="text-[11px] font-normal text-slate-500">
                                  · {(stage.stepType || 'agent_task').replace(/_/g, ' ')}
                                </span>
                                {stage.requiresApproval && (
                                  <span className="text-[11px] font-semibold text-indigo-700">
                                    · Human Gatekeeper
                                  </span>
                                )}
                              </h4>
                              <p className="text-[11px] text-slate-600 mt-1">{stage.description}</p>
                              <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-1">
                                Agent: {stage.agentId} · Retries: {stage.retryPolicy?.maxRetries ?? 1}
                                {liveStep?.attempts ? ` · Attempts: ${liveStep.attempts}` : ''}
                                {liveStep?.durationMs ? ` · ${liveStep.durationMs} ms` : ''}
                                {liveStep?.branchTaken ? ` · Branch: ${liveStep.branchTaken.toUpperCase()}` : ''}
                              </div>

                              {stage.stepType === 'condition' && stage.condition && (
                                <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-mono text-indigo-700">
                                  <GitBranch className="w-3 h-3" />
                                  <span>
                                    If {stage.condition.field} {stage.condition.operator}{' '}
                                    {String(stage.condition.value ?? '')}
                                  </span>
                                </div>
                              )}

                              {(liveStep?.outputSummary || stage.lastOutput) && (
                                <div className="mt-2 p-2.5 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-700">
                                  {liveStep?.outputSummary || String(stage.lastOutput)}
                                </div>
                              )}

                              {liveStep?.error && (
                                <div className="mt-2 p-2 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700">
                                  {liveStep.error}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="shrink-0">
                            {isWaitingApproval ? (
                              <button
                                type="button"
                                onClick={() => handleApproveInline(selectedWf.id, stage.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>Authorize & Approve</span>
                              </button>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-semibold capitalize ${
                                  isCompleted
                                    ? 'text-emerald-700'
                                    : isRunning
                                    ? 'text-blue-700'
                                    : isFailed
                                    ? 'text-red-700'
                                    : 'text-slate-500'
                                }`}
                              >
                                {isCompleted ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : isRunning ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5" />
                                )}
                                <span>{effectiveStatus.replace(/_/g, ' ')}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Execution History */}
                <div className="pt-5 border-t border-slate-200">
                  <div className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3">
                    Execution Audit History ({executions.length})
                  </div>
                  {executions.length > 0 ? (
                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {executions.map((exec) => (
                        <button
                          key={exec.executionId}
                          type="button"
                          onClick={() => setActiveExecution(exec)}
                          className={`w-full text-left p-3 rounded-lg border flex items-center justify-between text-xs transition-colors ${
                            activeExecution?.executionId === exec.executionId
                              ? 'border-blue-400 bg-blue-50/40'
                              : 'border-slate-200 bg-slate-50 hover:bg-slate-100/70'
                          }`}
                        >
                          <div className="font-mono tabular-nums">
                            <span className="font-semibold text-slate-900">
                              {exec.executionId}
                            </span>
                            <span className="text-slate-500 ml-2">
                              {exec.triggeredBy} · {new Date(exec.startedAt).toLocaleString()}
                            </span>
                          </div>
                          <span
                            className={`text-[11px] font-semibold capitalize ${
                              exec.status === 'completed'
                                ? 'text-emerald-700'
                                : exec.status === 'waiting_approval' || exec.status === 'paused'
                                ? 'text-amber-700'
                                : exec.status === 'failed'
                                ? 'text-red-700'
                                : 'text-blue-700'
                            }`}
                          >
                            {exec.status.replace(/_/g, ' ')}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="p-4 rounded-lg bg-slate-50 text-center text-xs text-slate-400">
                      No executions run yet. Click "Run Pipeline" to start.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="py-16 text-center bg-white rounded-xl border border-slate-200 px-4">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-3">
            <WorkflowIcon className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-800">No workflows created yet</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            Design multi-agent pipelines with RAG retrieval, data analysis, conditional branches, schedules, and approval gates.
          </p>
          <button
            type="button"
            onClick={openCreateBuilder}
            className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Design First Workflow</span>
          </button>
        </div>
      )}

      {/* Visual Workflow Builder Modal (Create & Edit) */}
      {isBuilderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="w-full max-w-3xl bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editingWfId ? 'Edit Autonomous Workflow' : 'Create Autonomous Workflow'}
                </h3>
                <p className="text-xs text-slate-500">
                  Configure triggers, sequential steps, conditional branches, and approval gates
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBuilderOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {builderError && (
              <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{builderError}</span>
              </div>
            )}

            <form onSubmit={handleSaveWorkflow} className="mt-4 flex-1 overflow-y-auto pr-1 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Workflow Name
                  </label>
                  <input
                    type="text"
                    required
                    value={wfName}
                    onChange={(e) => setWfName(e.target.value)}
                    placeholder="e.g. Monthly Business Intelligence Review"
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    value={wfStatus}
                    onChange={(e) => setWfStatus(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                  >
                    <option value="active">Active</option>
                    <option value="draft">Draft</option>
                    <option value="paused">Paused</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={wfDesc}
                  onChange={(e) => setWfDesc(e.target.value)}
                  placeholder="Describe the objective and expected outputs..."
                  className="w-full p-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                />
              </div>

              {/* Trigger Configuration */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                <div className="text-xs font-bold text-slate-800">Trigger Configuration</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Trigger Type
                    </label>
                    <select
                      value={triggerType}
                      onChange={(e) => setTriggerType(e.target.value as any)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                    >
                      <option value="manual">Manual Execution</option>
                      <option value="scheduled">Scheduled Date / Time</option>
                      <option value="document_uploaded">Document Upload Event</option>
                      <option value="user_request">User Request Match</option>
                      <option value="webhook">External Webhook</option>
                    </select>
                  </div>

                  {triggerType === 'document_uploaded' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Filename Filter (optional)
                      </label>
                      <input
                        type="text"
                        value={docFilenameFilter}
                        onChange={(e) => setDocFilenameFilter(e.target.value)}
                        placeholder="e.g. monthly, revenue, q4"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                  )}

                  {triggerType === 'user_request' && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Request Pattern (optional)
                      </label>
                      <input
                        type="text"
                        value={userReqPattern}
                        onChange={(e) => setUserReqPattern(e.target.value)}
                        placeholder="e.g. monthly report"
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                  )}
                </div>

                {triggerType === 'scheduled' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Run At (Date & Time)
                      </label>
                      <input
                        type="datetime-local"
                        value={scheduleRunAt}
                        onChange={(e) => setScheduleRunAt(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Timezone (IANA)
                      </label>
                      <input
                        type="text"
                        value={scheduleTimezone}
                        onChange={(e) => setScheduleTimezone(e.target.value)}
                        placeholder="UTC"
                        className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Recurrence
                      </label>
                      <select
                        value={scheduleRecurrence}
                        onChange={(e) => setScheduleRecurrence(e.target.value as any)}
                        className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                      >
                        <option value="once">Run Once</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Visual Step Builder */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-800">
                    Workflow Steps ({draftStages.length})
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDraftStages(defaultMonthlyTemplate())}
                      className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md"
                    >
                      Load Monthly BI Template
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftStages((prev) => [
                          ...prev,
                          createEmptyStage(prev.length + 1, 'agent_task'),
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Step</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  {draftStages.map((stage, idx) => (
                    <div
                      key={stage.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800 font-mono">
                          Step {idx + 1}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveDraftStage(idx, -1)}
                            className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30"
                            title="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === draftStages.length - 1}
                            onClick={() => moveDraftStage(idx, 1)}
                            className="p-1 text-slate-500 hover:text-slate-900 disabled:opacity-30"
                            title="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={draftStages.length <= 1}
                            onClick={() =>
                              setDraftStages((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-red-500 hover:text-red-700 disabled:opacity-30"
                            title="Remove step"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={stage.name}
                          onChange={(e) => updateDraftStage(idx, { name: e.target.value })}
                          placeholder="Step title"
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                        />
                        <select
                          value={stage.stepType}
                          onChange={(e) => {
                            const nextType = e.target.value as WorkflowStepType;
                            const meta = STEP_TYPE_OPTIONS.find((o) => o.value === nextType);
                            updateDraftStage(idx, {
                              stepType: nextType,
                              agentId: meta?.defaultAgent || stage.agentId,
                              requiresApproval: nextType === 'human_approval',
                            });
                          }}
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                        >
                          {STEP_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={stage.agentId}
                          onChange={(e) => updateDraftStage(idx, { agentId: e.target.value })}
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                        >
                          {AGENT_OPTIONS.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <input
                          type="text"
                          value={stage.description}
                          onChange={(e) => updateDraftStage(idx, { description: e.target.value })}
                          placeholder="Step description"
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                        />
                        {stage.stepType !== 'condition' && stage.stepType !== 'human_approval' && (
                          <input
                            type="text"
                            value={stage.prompt}
                            onChange={(e) => updateDraftStage(idx, { prompt: e.target.value })}
                            placeholder={
                              stage.stepType === 'rag_retrieval'
                                ? 'RAG search query...'
                                : 'Instruction prompt...'
                            }
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900"
                          />
                        )}
                      </div>

                      {stage.stepType === 'condition' && (
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                          <select
                            value={stage.conditionField}
                            onChange={(e) =>
                              updateDraftStage(idx, { conditionField: e.target.value })
                            }
                            className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                          >
                            <option value="sourcesCount">sourcesCount</option>
                            <option value="hasMetrics">hasMetrics</option>
                            <option value="hasAnalysis">hasAnalysis</option>
                            <option value="reviewerApproved">reviewerApproved</option>
                            <option value="lastOutputContains">lastOutputContains</option>
                          </select>
                          <select
                            value={stage.conditionOperator}
                            onChange={(e) =>
                              updateDraftStage(idx, {
                                conditionOperator: e.target.value as any,
                              })
                            }
                            className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                          >
                            <option value="gte">&gt;=</option>
                            <option value="gt">&gt;</option>
                            <option value="lt">&lt;</option>
                            <option value="eq">==</option>
                            <option value="contains">contains</option>
                            <option value="truthy">truthy</option>
                          </select>
                          <input
                            type="text"
                            value={stage.conditionValue}
                            onChange={(e) =>
                              updateDraftStage(idx, { conditionValue: e.target.value })
                            }
                            placeholder="Value"
                            className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                          />
                          <select
                            value={stage.trueNextStageId}
                            onChange={(e) =>
                              updateDraftStage(idx, { trueNextStageId: e.target.value })
                            }
                            className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                          >
                            <option value="">True: Next step</option>
                            {draftStages.slice(idx + 1).map((target) => (
                              <option key={target.id} value={target.id}>
                                True -&gt; {target.name}
                              </option>
                            ))}
                          </select>
                          <select
                            value={stage.falseNextStageId}
                            onChange={(e) =>
                              updateDraftStage(idx, { falseNextStageId: e.target.value })
                            }
                            className="px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                          >
                            <option value="">False: Next step</option>
                            {draftStages.slice(idx + 1).map((target) => (
                              <option key={target.id} value={target.id}>
                                False -&gt; {target.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-600">
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={stage.requiresApproval || stage.stepType === 'human_approval'}
                            disabled={stage.stepType === 'human_approval'}
                            onChange={(e) =>
                              updateDraftStage(idx, { requiresApproval: e.target.checked })
                            }
                          />
                          <span>Require human approval gate</span>
                        </label>
                        <div className="inline-flex items-center gap-1.5">
                          <span>Max retries:</span>
                          <select
                            value={stage.maxRetries}
                            onChange={(e) =>
                              updateDraftStage(idx, { maxRetries: Number(e.target.value) })
                            }
                            className="px-2 py-0.5 bg-white border border-slate-200 rounded"
                          >
                            <option value={0}>0</option>
                            <option value={1}>1</option>
                            <option value={2}>2</option>
                            <option value={3}>3</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsBuilderOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingBuilder}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs disabled:opacity-50"
                >
                  {isSavingBuilder
                    ? 'Saving...'
                    : editingWfId
                    ? 'Save Changes'
                    : 'Save Workflow'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
