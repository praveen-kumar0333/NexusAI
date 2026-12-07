import mongoose from 'mongoose';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.ts';
import { verifyWorkspaceAccess } from '../middleware/workspaceAccess.ts';
import { redactSensitive } from '../middleware/errorHandler.ts';
import { WorkflowModel, IWorkflow } from '../models/Workflow.ts';
import { WorkflowExecutionModel, IWorkflowExecutionRecord } from '../models/WorkflowExecution.ts';
import { ApprovalRequestModel } from '../models/ApprovalRequest.ts';
import { ScheduledJobModel } from '../models/ScheduledJob.ts';
import { ActivityModel } from '../models/Activity.ts';
import {
  startWorkflowExecution,
  pauseWorkflowExecution,
  resumeWorkflowExecution,
  retryWorkflowExecution,
  cancelWorkflowExecution,
  handleApprovalDecision,
} from '../services/workflowEngine.ts';
import { isValidTimezone, syncWorkflowScheduleJob } from '../services/workflowScheduler.ts';

const ALLOWED_WORKFLOW_STATUSES = ['draft', 'active', 'paused', 'completed', 'archived'];
const ALLOWED_TRIGGER_TYPES = ['manual', 'document_uploaded', 'scheduled', 'user_request', 'webhook'];

function formatWorkflow(w: IWorkflow) {
  return {
    id: w._id.toString(),
    workspaceId: w.workspaceId,
    name: w.name,
    description: w.description,
    triggerType: w.triggerType,
    triggerConfig: w.triggerConfig || {},
    status: w.status,
    stages: w.stages,
    executionHistory: w.executionHistory,
    createdBy: w.createdBy,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
  };
}

function formatWorkflowExecution(e: IWorkflowExecutionRecord) {
  return {
    id: e._id.toString(),
    executionId: e.executionId,
    workflowId: e.workflowId,
    workflowName: e.workflowName,
    workspaceId: e.workspaceId,
    userId: e.userId,
    userName: e.userName,
    triggeredBy: e.triggeredBy,
    triggerContext: e.triggerContext || {},
    status: e.status,
    currentStageId: e.currentStageId,
    stepStates: e.stepStates || [],
    approvalId: e.approvalId || null,
    generatedReportId: e.generatedReportId || null,
    error: e.error || null,
    startedAt: e.startedAt,
    completedAt: e.completedAt || null,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function normalizeStages(stages: any[] | undefined) {
  if (!Array.isArray(stages) || stages.length === 0) {
    return [
      {
        id: `stage_rag_${Date.now()}`,
        name: 'Knowledge-Base Retrieval',
        stepType: 'rag_retrieval',
        agentId: 'agent_research_01',
        order: 1,
        description: 'Retrieve grounded evidence from workspace documents via ChromaDB.',
        requiresApproval: false,
        status: 'pending',
        retryPolicy: { maxRetries: 1, backoffMs: 600 },
        config: { topK: 6 },
      },
      {
        id: `stage_analysis_${Date.now() + 1}`,
        name: 'Quantitative Data Analysis',
        stepType: 'data_analysis',
        agentId: 'agent_analyst_01',
        order: 2,
        description: 'Run deterministic calculations, comparisons, and trend analysis.',
        requiresApproval: false,
        status: 'pending',
        retryPolicy: { maxRetries: 1, backoffMs: 600 },
        config: {},
      },
      {
        id: `stage_report_${Date.now() + 2}`,
        name: 'Executive Report Generation',
        stepType: 'report_generation',
        agentId: 'agent_report_01',
        order: 3,
        description: 'Synthesize executive summary, metrics, recommendations, and citations.',
        requiresApproval: false,
        status: 'pending',
        retryPolicy: { maxRetries: 1, backoffMs: 600 },
        config: { category: 'workflow_output' },
      },
      {
        id: `stage_approval_${Date.now() + 3}`,
        name: 'Human Approval Gate',
        stepType: 'human_approval',
        agentId: 'human_reviewer',
        order: 4,
        description: 'Review synthesized executive report before publishing to Reports Dashboard.',
        requiresApproval: true,
        status: 'pending',
        retryPolicy: { maxRetries: 0, backoffMs: 500 },
        config: { actionType: 'publish_executive_report' },
      },
    ];
  }

  return stages.map((s, idx) => ({
    id: s.id || `stage_${idx + 1}_${Date.now()}`,
    name: String(s.name || `Step ${idx + 1}`).trim(),
    stepType: s.stepType || (s.requiresApproval ? 'human_approval' : 'agent_task'),
    agentId: s.agentId || (s.stepType === 'human_approval' ? 'human_reviewer' : 'agent_research_01'),
    order: typeof s.order === 'number' ? s.order : idx + 1,
    description: String(s.description || ''),
    requiresApproval: Boolean(s.requiresApproval || s.stepType === 'human_approval'),
    status: s.status || 'pending',
    condition: s.condition || undefined,
    retryPolicy: {
      maxRetries: Math.min(3, Math.max(0, Number(s.retryPolicy?.maxRetries ?? 1))),
      backoffMs: Math.min(10000, Math.max(100, Number(s.retryPolicy?.backoffMs ?? 600))),
    },
    config: s.config || {},
  }));
}

export async function listWorkflows(req: AuthenticatedRequest, res: Response) {
  try {
    const workspaceId = (req.query.workspaceId as string) || req.user?.activeWorkspaceId || '';
    const access = await verifyWorkspaceAccess(workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const workflows = await WorkflowModel.find({ workspaceId }).sort({ createdAt: -1 });
    return res.json({
      success: true,
      data: workflows.map(formatWorkflow),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function createWorkflow(req: AuthenticatedRequest, res: Response) {
  try {
    const { workspaceId, name, description, triggerType, triggerConfig, status, stages } = req.body;
    const targetWorkspaceId = workspaceId || req.user?.activeWorkspaceId || '';
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';

    const access = await verifyWorkspaceAccess(targetWorkspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({
        success: false,
        error: { message: 'Workflow name is required.' },
      });
    }

    const effectiveTrigger = triggerType || 'manual';
    if (!ALLOWED_TRIGGER_TYPES.includes(effectiveTrigger)) {
      return res.status(400).json({ success: false, error: { message: 'Invalid triggerType.' } });
    }
    if (status !== undefined && !ALLOWED_WORKFLOW_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, error: { message: 'Invalid workflow status.' } });
    }
    if (effectiveTrigger === 'scheduled') {
      const tz = triggerConfig?.schedule?.timezone || 'UTC';
      if (!isValidTimezone(tz)) {
        return res.status(400).json({
          success: false,
          error: { message: `Invalid IANA timezone: ${tz}` },
        });
      }
      const runAt = triggerConfig?.schedule?.runAt || triggerConfig?.schedule?.nextRunAt;
      if (!runAt || Number.isNaN(new Date(runAt).getTime())) {
        return res.status(400).json({
          success: false,
          error: { message: 'Scheduled trigger requires a valid schedule date/time (runAt).' },
        });
      }
    }

    const normalizedStages = normalizeStages(stages);
    const newWorkflow = await WorkflowModel.create({
      workspaceId: targetWorkspaceId,
      name: name.trim(),
      description: (description && String(description).trim()) || 'Autonomous multi-agent workflow sequence.',
      triggerType: effectiveTrigger,
      triggerConfig: triggerConfig || {},
      status: status || 'active',
      stages: normalizedStages,
      executionHistory: [],
      createdBy: userId,
    });

    await syncWorkflowScheduleJob(newWorkflow, userName);

    const wfId = newWorkflow._id.toString();
    await ActivityModel.create({
      workspaceId: targetWorkspaceId,
      userId,
      userName,
      actionType: 'workflow_created',
      entityType: 'workflow',
      entityId: wfId,
      entityTitle: newWorkflow.name,
      description: `Created workflow "${newWorkflow.name}" with ${newWorkflow.stages.length} steps`,
    });

    return res.status(201).json({
      success: true,
      data: formatWorkflow(newWorkflow),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getWorkflow(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found.' } });
    }
    const wf = await WorkflowModel.findById(id);
    if (!wf) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found in MongoDB.' } });
    }

    const access = await verifyWorkspaceAccess(wf.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    return res.json({
      success: true,
      data: formatWorkflow(wf),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function updateWorkflow(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found.' } });
    }
    const wf = await WorkflowModel.findById(id);
    if (!wf) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found.' } });
    }

    const access = await verifyWorkspaceAccess(wf.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const { name, description, triggerType, triggerConfig, status, stages } = req.body;
    if (name !== undefined) {
      if (!String(name).trim()) {
        return res.status(400).json({ success: false, error: { message: 'Workflow name cannot be empty.' } });
      }
      wf.name = String(name).trim();
    }
    if (description !== undefined) wf.description = String(description).trim();
    if (triggerType !== undefined) {
      if (!ALLOWED_TRIGGER_TYPES.includes(triggerType)) {
        return res.status(400).json({ success: false, error: { message: 'Invalid triggerType.' } });
      }
      wf.triggerType = triggerType;
    }
    if (triggerConfig !== undefined) {
      if (triggerConfig?.schedule?.timezone && !isValidTimezone(triggerConfig.schedule.timezone)) {
        return res.status(400).json({
          success: false,
          error: { message: `Invalid timezone: ${triggerConfig.schedule.timezone}` },
        });
      }
      wf.triggerConfig = triggerConfig;
    }
    if (status !== undefined) {
      if (!ALLOWED_WORKFLOW_STATUSES.includes(status)) {
        return res.status(400).json({ success: false, error: { message: 'Invalid workflow status.' } });
      }
      wf.status = status;
    }
    if (Array.isArray(stages) && stages.length > 0) {
      wf.stages = normalizeStages(stages) as any;
    }

    await wf.save();
    await syncWorkflowScheduleJob(wf, req.user?.name || 'User');

    return res.json({
      success: true,
      data: formatWorkflow(wf),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function duplicateWorkflow(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found.' } });
    }
    const source = await WorkflowModel.findById(id);
    if (!source) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found.' } });
    }

    const access = await verifyWorkspaceAccess(source.workspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const clonedStages = source.stages.map((s: any, idx: number) => ({
      id: `stage_${idx + 1}_${Date.now()}`,
      name: s.name,
      stepType: s.stepType || 'agent_task',
      agentId: s.agentId,
      order: s.order,
      description: s.description,
      requiresApproval: s.requiresApproval,
      status: 'pending',
      condition: s.condition,
      retryPolicy: s.retryPolicy || { maxRetries: 1, backoffMs: 600 },
      config: s.config || {},
    }));

    const copy = await WorkflowModel.create({
      workspaceId: source.workspaceId,
      name: `${source.name} (Copy)`,
      description: source.description,
      triggerType: source.triggerType,
      triggerConfig: source.triggerConfig || {},
      status: 'draft',
      stages: clonedStages,
      executionHistory: [],
      createdBy: userId,
    });

    await ActivityModel.create({
      workspaceId: source.workspaceId,
      userId,
      userName,
      actionType: 'workflow_created',
      entityType: 'workflow',
      entityId: copy._id.toString(),
      entityTitle: copy.name,
      description: `Duplicated workflow "${source.name}" as "${copy.name}".`,
    });

    return res.status(201).json({
      success: true,
      data: formatWorkflow(copy),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function deleteWorkflow(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found.' } });
    }
    const wf = await WorkflowModel.findById(id);
    if (!wf) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found.' } });
    }

    const access = await verifyWorkspaceAccess(wf.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    await ScheduledJobModel.updateMany(
      { workflowId: id, status: 'pending' },
      { $set: { status: 'cancelled' } }
    );
    await WorkflowModel.findByIdAndDelete(id);

    return res.json({
      success: true,
      data: { id, name: wf.name },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function executeWorkflow(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found.' } });
    }
    const wf = await WorkflowModel.findById(id);
    if (!wf) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found in MongoDB.' } });
    }

    const access = await verifyWorkspaceAccess(wf.workspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const execDoc = await startWorkflowExecution({
      workflow: wf,
      userId,
      userName,
      triggeredBy: (req.body?.triggeredBy as any) || 'manual',
      triggerContext: req.body?.triggerContext || {},
    });

    const refreshedWf = await WorkflowModel.findById(id);
    return res.json({
      success: true,
      data: {
        workflow: formatWorkflow(refreshedWf || wf),
        execution: formatWorkflowExecution(execDoc),
      },
    });
  } catch (err: any) {
    if (err.message?.includes('DUPLICATE_EXECUTION')) {
      return res.status(409).json({ success: false, error: { message: err.message } });
    }
    return res.status(500).json({ success: false, error: { message: err.message } });
  }
}

export async function triggerWorkflowByUserRequest(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';
    const { workspaceId, request, workflowId, dateRange } = req.body;
    const targetWorkspaceId = workspaceId || req.user?.activeWorkspaceId || '';

    const access = await verifyWorkspaceAccess(targetWorkspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    if (!request || !String(request).trim()) {
      return res.status(400).json({ success: false, error: { message: 'request is required.' } });
    }

    let targetWorkflow: IWorkflow | null = null;
    if (workflowId && mongoose.Types.ObjectId.isValid(workflowId)) {
      targetWorkflow = await WorkflowModel.findOne({ _id: workflowId, workspaceId: targetWorkspaceId });
    } else {
      const candidates = await WorkflowModel.find({
        workspaceId: targetWorkspaceId,
        triggerType: 'user_request',
        status: 'active',
      }).sort({ updatedAt: -1 });
      const lowerReq = String(request).toLowerCase();
      targetWorkflow =
        candidates.find((c) => {
          const pat = c.triggerConfig?.userRequestPattern?.trim().toLowerCase();
          return pat ? lowerReq.includes(pat) : true;
        }) || null;
    }

    if (!targetWorkflow) {
      return res.status(404).json({
        success: false,
        error: { message: 'No matching active user-request workflow found in this workspace.' },
      });
    }

    const execDoc = await startWorkflowExecution({
      workflow: targetWorkflow,
      userId,
      userName,
      triggeredBy: 'user_request',
      triggerContext: {
        request: String(request).trim(),
        query: String(request).trim(),
        dateRange: dateRange || '',
      },
    });

    return res.status(201).json({
      success: true,
      data: formatWorkflowExecution(execDoc),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function listWorkflowExecutions(req: AuthenticatedRequest, res: Response) {
  try {
    const workspaceId = (req.query.workspaceId as string) || req.user?.activeWorkspaceId || '';
    const workflowId = req.query.workflowId as string | undefined;

    const access = await verifyWorkspaceAccess(workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const filter: Record<string, any> = { workspaceId };
    if (workflowId) filter.workflowId = workflowId;

    const runs = await WorkflowExecutionModel.find(filter).sort({ createdAt: -1 }).limit(60);
    return res.json({
      success: true,
      data: runs.map(formatWorkflowExecution),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getWorkflowExecution(req: AuthenticatedRequest, res: Response) {
  try {
    const { executionId } = req.params;
    const execDoc = await WorkflowExecutionModel.findOne({ executionId });
    if (!execDoc) {
      return res.status(404).json({ success: false, error: { message: 'Workflow execution not found.' } });
    }

    const access = await verifyWorkspaceAccess(execDoc.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    return res.json({
      success: true,
      data: formatWorkflowExecution(execDoc),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function pauseExecutionAction(req: AuthenticatedRequest, res: Response) {
  try {
    const { executionId } = req.params;
    const userId = req.user?.id;
    const execDoc = await WorkflowExecutionModel.findOne({ executionId });
    if (!execDoc) {
      return res.status(404).json({ success: false, error: { message: 'Execution not found.' } });
    }
    const access = await verifyWorkspaceAccess(execDoc.workspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const updated = await pauseWorkflowExecution(executionId, userId, req.user?.name || 'User');
    return res.json({ success: true, data: formatWorkflowExecution(updated) });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function resumeExecutionAction(req: AuthenticatedRequest, res: Response) {
  try {
    const { executionId } = req.params;
    const userId = req.user?.id;
    const execDoc = await WorkflowExecutionModel.findOne({ executionId });
    if (!execDoc) {
      return res.status(404).json({ success: false, error: { message: 'Execution not found.' } });
    }
    const access = await verifyWorkspaceAccess(execDoc.workspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const updated = await resumeWorkflowExecution(executionId, userId, req.user?.name || 'User');
    return res.json({ success: true, data: formatWorkflowExecution(updated) });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function retryExecutionAction(req: AuthenticatedRequest, res: Response) {
  try {
    const { executionId } = req.params;
    const userId = req.user?.id;
    const execDoc = await WorkflowExecutionModel.findOne({ executionId });
    if (!execDoc) {
      return res.status(404).json({ success: false, error: { message: 'Execution not found.' } });
    }
    const access = await verifyWorkspaceAccess(execDoc.workspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const updated = await retryWorkflowExecution(executionId, userId, req.user?.name || 'User');
    return res.json({ success: true, data: formatWorkflowExecution(updated) });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function cancelExecutionAction(req: AuthenticatedRequest, res: Response) {
  try {
    const { executionId } = req.params;
    const userId = req.user?.id;
    const execDoc = await WorkflowExecutionModel.findOne({ executionId });
    if (!execDoc) {
      return res.status(404).json({ success: false, error: { message: 'Execution not found.' } });
    }
    const access = await verifyWorkspaceAccess(execDoc.workspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const updated = await cancelWorkflowExecution(executionId, userId, req.user?.name || 'User');
    return res.json({ success: true, data: formatWorkflowExecution(updated) });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function listScheduledJobs(req: AuthenticatedRequest, res: Response) {
  try {
    const workspaceId = (req.query.workspaceId as string) || req.user?.activeWorkspaceId || '';
    const access = await verifyWorkspaceAccess(workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const jobs = await ScheduledJobModel.find({ workspaceId }).sort({ scheduledFor: 1 }).limit(50);
    return res.json({
      success: true,
      data: jobs.map((j) => ({
        id: j._id.toString(),
        jobId: j.jobId,
        workflowId: j.workflowId,
        workflowName: j.workflowName,
        workspaceId: j.workspaceId,
        scheduledFor: j.scheduledFor,
        timezone: j.timezone,
        recurrence: j.recurrence,
        status: j.status,
        executionId: j.executionId || null,
        lastError: j.lastError || null,
        dispatchedAt: j.dispatchedAt || null,
        completedAt: j.completedAt || null,
      })),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function approveStage(req: AuthenticatedRequest, res: Response) {
  try {
    const { id, stageId } = req.params;
    const userId = req.user?.id;
    const userName = req.user?.name || 'Authorized Supervisor';

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found.' } });
    }
    const wf = await WorkflowModel.findById(id);
    if (!wf) {
      return res.status(404).json({ success: false, error: { message: 'Workflow not found in MongoDB.' } });
    }

    const access = await verifyWorkspaceAccess(wf.workspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const pendingApproval = await ApprovalRequestModel.findOne({
      workflowId: id,
      stageId,
      status: 'pending',
    }).sort({ createdAt: -1 });

    if (pendingApproval) {
      await handleApprovalDecision({
        approvalId: pendingApproval.approvalId,
        decision: 'approved',
        comment: req.body?.comment || 'Approved via workflow stage endpoint',
        userId,
        userName,
      });
      const updatedWf = await WorkflowModel.findById(id);
      return res.json({
        success: true,
        data: formatWorkflow(updatedWf || wf),
      });
    }

    const stage = wf.stages.find((s: any) => s.id === stageId);
    if (!stage) {
      return res.status(404).json({ success: false, error: { message: 'Stage not found.' } });
    }

    stage.status = 'completed';
    const hasStagesAfter = wf.stages.some(
      (s: any) => s.order > stage.order && s.status !== 'completed' && s.status !== 'skipped'
    );

    const activeExec = await WorkflowExecutionModel.findOne({
      workflowId: id,
      status: { $in: ['queued', 'running', 'waiting_approval', 'paused'] },
    }).sort({ createdAt: -1 });

    if (activeExec) {
      activeExec.contextData = {
        ...(activeExec.contextData || {}),
        approvedStages: {
          ...(activeExec.contextData?.approvedStages || {}),
          [stageId]: {
            decisionBy: userId,
            decisionByName: userName,
            comment: req.body?.comment || 'Approved via workflow stage endpoint',
            decidedAt: new Date().toISOString(),
          },
        },
      };
      activeExec.markModified('contextData');

      const st = activeExec.stepStates.find((s: any) => s.stageId === stageId);
      if (st) {
        st.status = 'completed';
        st.completedAt = new Date();
        st.outputSummary = `Approved directly by ${userName}.`;
      }
      if (!hasStagesAfter) {
        for (const step of activeExec.stepStates) {
          if (step.status === 'pending' || step.status === 'running') {
            step.status = 'completed';
            step.completedAt = new Date();
          }
        }
        activeExec.status = 'completed';
        activeExec.completedAt = new Date();
      }
      await activeExec.save();
    }

    if (!hasStagesAfter) {
      for (const s of wf.stages) {
        if (s.status === 'pending' || s.status === 'in_progress' || s.status === 'waiting_approval') {
          s.status = 'completed';
        }
      }
      if (wf.executionHistory?.length > 0) {
        wf.executionHistory[0].status = 'completed';
        wf.executionHistory[0].completedAt = new Date();
      }
      wf.status = 'completed';
    }

    await wf.save();

    await ActivityModel.create({
      workspaceId: wf.workspaceId,
      userId,
      userName,
      actionType: 'workflow_approved',
      entityType: 'workflow',
      entityId: id,
      entityTitle: wf.name,
      description: `Authorized and approved stage "${stage.name}" on workflow "${wf.name}".`,
    });

    return res.json({
      success: true,
      data: formatWorkflow(wf),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}
