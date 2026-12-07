import { Response } from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { AuthenticatedRequest } from '../middleware/auth.ts';
import { verifyWorkspaceAccess } from '../middleware/workspaceAccess.ts';
import { redactSensitive } from '../middleware/errorHandler.ts';
import { AgentModel } from '../models/Agent.ts';
import { AgentExecutionModel, IAgentExecution } from '../models/AgentExecution.ts';
import { ActivityModel } from '../models/Activity.ts';
import { aiServiceProxy } from '../services/aiServiceProxy.ts';

const ORCHESTRATION_AGENT_IDS = [
  'agent_planning_01',
  'agent_research_01',
  'agent_analyst_01',
  'agent_report_01',
  'agent_reviewer_01',
];

const AGENT_KEY_TO_ID: Record<string, string> = {
  planner: 'agent_planning_01',
  planning: 'agent_planning_01',
  research: 'agent_research_01',
  analyst: 'agent_analyst_01',
  report: 'agent_report_01',
  reviewer: 'agent_reviewer_01',
  execution: 'agent_execution_01',
};

const activePollers = new Set<string>();

function formatAgent(a: any) {
  return {
    id: a._id.toString(),
    agentId: a.agentId,
    name: a.name,
    role: a.role,
    description: a.description,
    avatarIcon: a.avatarIcon,
    status: a.status,
    enabled: a.enabled !== undefined ? a.enabled : a.status !== 'offline',
    capabilities: a.capabilities,
    metrics: a.metrics,
    createdAt: a.createdAt,
  };
}

function formatExecution(e: IAgentExecution) {
  return {
    id: e._id.toString(),
    executionId: e.executionId,
    workspaceId: e.workspaceId,
    userId: e.userId,
    request: e.request,
    plan: e.plan || null,
    selectedAgents: e.selectedAgents || [],
    enabledAgents: e.enabledAgents || [],
    activities: e.activities || [],
    toolCalls: e.toolCalls || [],
    sources: e.sources || [],
    analyticalComputations: e.analyticalComputations || {},
    reviewSummary: e.reviewSummary || null,
    status: e.status,
    currentAgent: e.currentAgent || '',
    stepCount: e.stepCount || 0,
    revisionCount: e.revisionCount || 0,
    stepStatuses: e.stepStatuses || {},
    checkpointAvailable: Boolean(e.checkpointAvailable),
    interruptedAt: e.interruptedAt || null,
    finalResponse: e.finalResponse || '',
    error: e.error || null,
    createdAt: e.createdAt,
    completedAt: e.completedAt || null,
  };
}

async function applySnapshotToExecution(
  execDoc: IAgentExecution,
  snapshot: any,
  userName: string
): Promise<IAgentExecution> {
  // Never overwrite a locally-cancelled execution with stale running state
  if (execDoc.status === 'cancelled' && snapshot.status === 'running') {
    return execDoc;
  }

  const nextStatus: IAgentExecution['status'] = snapshot.status || execDoc.status;
  const isTerminal = ['completed', 'failed', 'cancelled'].includes(nextStatus);
  const completedAtValue = isTerminal
    ? execDoc.completedAt || (snapshot.completed_at ? new Date(snapshot.completed_at) : new Date())
    : null;

  const updateFields: Record<string, any> = {
    plan: snapshot.plan ?? execDoc.plan,
    selectedAgents: Array.isArray(snapshot.selected_agents)
      ? snapshot.selected_agents
      : execDoc.selectedAgents,
    activities: Array.isArray(snapshot.activities)
      ? snapshot.activities
      : execDoc.activities,
    toolCalls: Array.isArray(snapshot.tool_calls)
      ? snapshot.tool_calls
      : execDoc.toolCalls,
    sources: Array.isArray(snapshot.sources) ? snapshot.sources : execDoc.sources,
    analyticalComputations:
      snapshot.analytical_computations ?? execDoc.analyticalComputations,
    reviewSummary: snapshot.review_summary ?? execDoc.reviewSummary,
    status: nextStatus,
    currentAgent: snapshot.current_agent ?? '',
    stepCount: snapshot.step_count ?? execDoc.stepCount,
    revisionCount: snapshot.revision_count ?? execDoc.revisionCount,
    stepStatuses: snapshot.step_statuses ?? execDoc.stepStatuses ?? {},
    checkpointAvailable:
      typeof snapshot.checkpoint_available === 'boolean'
        ? snapshot.checkpoint_available
        : execDoc.checkpointAvailable ?? true,
    finalResponse: snapshot.final_response ?? execDoc.finalResponse,
    error: snapshot.error ?? null,
    completedAt: completedAtValue,
  };

  // Atomic conditional transition guard so terminal metrics/activity fire at most once
  const transitionedDoc = isTerminal
    ? await AgentExecutionModel.findOneAndUpdate(
        { executionId: execDoc.executionId, status: { $in: ['queued', 'running', 'interrupted'] } },
        { $set: updateFields },
        { new: true }
      )
    : null;

  if (transitionedDoc) {
    const involvedIds = Array.from(
      new Set(
        (transitionedDoc.selectedAgents || [])
          .map((key: string) => AGENT_KEY_TO_ID[key] || key)
          .filter((id: string) => id.startsWith('agent_'))
      )
    );
    if (involvedIds.length > 0 && transitionedDoc.status === 'completed') {
      await AgentModel.updateMany(
        { agentId: { $in: involvedIds } },
        {
          $inc: { 'metrics.tasksCompleted': 1 },
          $set: { 'metrics.lastActiveAt': new Date() },
        }
      );
    }

    await ActivityModel.create({
      workspaceId: transitionedDoc.workspaceId,
      userId: transitionedDoc.userId,
      userName,
      actionType: 'agent_task_dispatched',
      entityType: 'agent',
      entityId: transitionedDoc.executionId,
      entityTitle: `Multi-Agent Orchestration (${transitionedDoc.status})`,
      description: `LangGraph execution "${transitionedDoc.request.slice(0, 60)}" ${transitionedDoc.status}.`,
      metadata: {
        executionId: transitionedDoc.executionId,
        selectedAgents: transitionedDoc.selectedAgents,
        toolCallsCount: transitionedDoc.toolCalls.length,
      },
    });
    return transitionedDoc;
  }

  const updated = await AgentExecutionModel.findOneAndUpdate(
    { executionId: execDoc.executionId, status: { $ne: 'cancelled' } },
    { $set: updateFields },
    { new: true }
  );

  return updated || execDoc;
}

function startBackgroundSync(executionId: string, userName: string) {
  if (activePollers.has(executionId)) return;
  activePollers.add(executionId);

  const startedAt = Date.now();
  const maxDurationMs = 150_000;

  const tick = async () => {
    try {
      const execDoc = await AgentExecutionModel.findOne({ executionId });
      if (!execDoc || !['queued', 'running'].includes(execDoc.status)) {
        activePollers.delete(executionId);
        return;
      }

      if (Date.now() - startedAt > maxDurationMs) {
        await AgentExecutionModel.findOneAndUpdate(
          { executionId, status: { $in: ['queued', 'running'] } },
          {
            $set: {
              status: 'failed',
              error: 'Orchestration exceeded maximum execution window.',
              completedAt: new Date(),
            },
          }
        );
        activePollers.delete(executionId);
        return;
      }

      const pollRes = await aiServiceProxy.getOrchestrationStatus(executionId);
      if (pollRes.success && pollRes.execution) {
        const updated = await applySnapshotToExecution(execDoc, pollRes.execution, userName);
        if (['completed', 'failed', 'cancelled', 'interrupted'].includes(updated.status)) {
          activePollers.delete(executionId);
          return;
        }
      }

      setTimeout(tick, 400);
    } catch {
      activePollers.delete(executionId);
    }
  };

  setTimeout(tick, 350);
}

export async function listAgents(_req: AuthenticatedRequest, res: Response) {
  try {
    const agents = await AgentModel.find().sort({ createdAt: 1 });
    return res.json({
      success: true,
      data: agents.map(formatAgent),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function listRegisteredTools(_req: AuthenticatedRequest, res: Response) {
  try {
    const tools = await aiServiceProxy.listTools();
    return res.json({
      success: true,
      data: tools,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getAgent(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const isObjectId = mongoose.Types.ObjectId.isValid(id);
    const agent = await AgentModel.findOne(
      isObjectId ? { $or: [{ _id: id }, { agentId: id }] } : { agentId: id }
    );

    if (!agent) {
      return res.status(404).json({ success: false, error: { message: 'Agent not found in MongoDB.' } });
    }

    return res.json({
      success: true,
      data: formatAgent(agent),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function updateAgentStatus(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['idle', 'busy', 'offline'].includes(status)) {
      return res.status(400).json({
        success: false,
        error: { message: 'Status must be one of: idle, busy, offline' },
      });
    }

    const isObjectId = mongoose.Types.ObjectId.isValid(id);
    const agent = await AgentModel.findOne(
      isObjectId ? { $or: [{ _id: id }, { agentId: id }] } : { agentId: id }
    );

    if (!agent) {
      return res.status(404).json({ success: false, error: { message: 'Agent not found in MongoDB.' } });
    }

    agent.status = status;
    agent.enabled = status !== 'offline';
    agent.metrics.lastActiveAt = new Date();
    await agent.save();

    if (req.user?.activeWorkspaceId) {
      await ActivityModel.create({
        workspaceId: req.user.activeWorkspaceId,
        userId: req.user.id,
        userName: req.user.name,
        actionType: 'agent_task_dispatched',
        entityType: 'agent',
        entityId: agent._id.toString(),
        entityTitle: agent.name,
        description: `Updated ${agent.name} status to ${status}`,
      });
    }

    return res.json({
      success: true,
      data: formatAgent(agent),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function toggleAgentEnabled(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const { enabled } = req.body;

    const isObjectId = mongoose.Types.ObjectId.isValid(id);
    const agent = await AgentModel.findOne(
      isObjectId ? { $or: [{ _id: id }, { agentId: id }] } : { agentId: id }
    );

    if (!agent) {
      return res.status(404).json({ success: false, error: { message: 'Agent not found in MongoDB.' } });
    }

    const nextEnabled = typeof enabled === 'boolean' ? enabled : !agent.enabled;
    agent.enabled = nextEnabled;
    agent.status = nextEnabled ? 'idle' : 'offline';
    agent.metrics.lastActiveAt = new Date();
    await agent.save();

    if (req.user?.activeWorkspaceId) {
      await ActivityModel.create({
        workspaceId: req.user.activeWorkspaceId,
        userId: req.user.id,
        userName: req.user.name,
        actionType: 'agent_task_dispatched',
        entityType: 'agent',
        entityId: agent._id.toString(),
        entityTitle: agent.name,
        description: `${nextEnabled ? 'Enabled' : 'Disabled'} ${agent.name}`,
      });
    }

    return res.json({
      success: true,
      data: formatAgent(agent),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function executeSingleAgentTask(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const { description, workspaceId, context } = req.body;
    const userId = req.user?.id;
    const targetWorkspaceId = workspaceId || req.user?.activeWorkspaceId || '';

    const access = await verifyWorkspaceAccess(targetWorkspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    if (!description || typeof description !== 'string' || !description.trim()) {
      return res.status(400).json({
        success: false,
        error: { message: 'Task description is required.' },
      });
    }

    const isObjectId = mongoose.Types.ObjectId.isValid(id);
    const agent = await AgentModel.findOne(
      isObjectId ? { $or: [{ _id: id }, { agentId: id }] } : { agentId: id }
    );
    if (!agent) {
      return res.status(404).json({ success: false, error: { message: 'Agent not found.' } });
    }
    if (!agent.enabled || agent.status === 'offline') {
      return res.status(400).json({
        success: false,
        error: { message: `${agent.name} is currently disabled.` },
      });
    }

    const taskId = `task_${crypto.randomUUID().slice(0, 8)}`;
    const aiRes = await aiServiceProxy.executeSingleAgent({
      agentType: agent.agentId,
      taskId,
      description: description.trim(),
      workspaceId: targetWorkspaceId,
      context: context || {},
    });

    if (!aiRes.success) {
      return res.status(503).json({
        success: false,
        error: { message: aiRes.error || 'Single-agent execution failed.' },
      });
    }

    agent.metrics.tasksCompleted += 1;
    agent.metrics.lastActiveAt = new Date();
    await agent.save();

    await ActivityModel.create({
      workspaceId: targetWorkspaceId,
      userId,
      userName: req.user?.name || 'User',
      actionType: 'agent_task_dispatched',
      entityType: 'agent',
      entityId: agent.agentId,
      entityTitle: agent.name,
      description: `Executed single task on ${agent.name}: "${description.trim().slice(0, 60)}"`,
    });

    return res.json({
      success: true,
      data: aiRes.result,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function startOrchestrationExecution(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';
    const { workspaceId, request, maxSteps, maxRevisions, waitForCompletion } = req.body;
    const targetWorkspaceId = workspaceId || req.user?.activeWorkspaceId || '';

    const access = await verifyWorkspaceAccess(targetWorkspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    if (!request || typeof request !== 'string' || request.trim().length < 2) {
      return res.status(400).json({
        success: false,
        error: { message: 'Orchestration request must be a non-empty string.' },
      });
    }
    const cleanRequest = request.trim();
    if (cleanRequest.length > 8000) {
      return res.status(400).json({
        success: false,
        error: { message: 'Orchestration request exceeds 8000 character limit.' },
      });
    }

    // Duplicate submission protection: reject identical active running request or rapid double-click
    const recentCutoff = new Date(Date.now() - 2500);
    const duplicate = await AgentExecutionModel.findOne({
      userId,
      workspaceId: targetWorkspaceId,
      request: cleanRequest,
      $or: [{ status: 'running' }, { createdAt: { $gte: recentCutoff } }],
    });
    if (duplicate) {
      return res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_EXECUTION',
          message: 'An identical orchestration request was just submitted or is currently running.',
        },
      });
    }

    // Determine enabled specialist agents from MongoDB
    const allSpecialists = await AgentModel.find({
      agentId: { $in: ORCHESTRATION_AGENT_IDS },
    });
    const enabledAgents = allSpecialists
      .filter((a) => a.enabled !== false && a.status !== 'offline')
      .map((a) => a.agentId);

    if (enabledAgents.length === 0) {
      return res.status(400).json({
        success: false,
        error: { message: 'All orchestration specialist agents are disabled. Enable at least one agent to run.' },
      });
    }

    const executionId = `exec_${crypto.randomBytes(6).toString('hex')}`;
    const execDoc = await AgentExecutionModel.create({
      executionId,
      userId,
      workspaceId: targetWorkspaceId,
      request: cleanRequest,
      enabledAgents,
      selectedAgents: [],
      activities: [
        {
          agentId: 'orchestrator',
          agentName: 'LangGraph Orchestrator',
          action: 'execution_started',
          status: 'running',
          summary: 'Initialized LangGraph stateful multi-agent pipeline.',
          timestamp: new Date().toISOString(),
        },
      ],
      toolCalls: [],
      sources: [],
      status: 'running',
      currentAgent: 'agent_planning_01',
    });

    if (waitForCompletion) {
      const aiRes = await aiServiceProxy.startOrchestration({
        executionId,
        workspaceId: targetWorkspaceId,
        userId,
        request: cleanRequest,
        enabledAgents,
        maxSteps: maxSteps ?? 12,
        maxRevisions: maxRevisions ?? 1,
        asyncMode: false,
      });

      if (!aiRes.success || !aiRes.execution) {
        execDoc.status = 'failed';
        execDoc.error = aiRes.error || 'LangGraph orchestration failed.';
        execDoc.completedAt = new Date();
        await execDoc.save();
        return res.status(503).json({
          success: false,
          error: { message: execDoc.error },
          data: formatExecution(execDoc),
        });
      }

      const updated = await applySnapshotToExecution(execDoc, aiRes.execution, userName);
      return res.status(201).json({
        success: true,
        data: formatExecution(updated),
      });
    }

    // Async mode: kick off background execution in FastAPI + sync updates to MongoDB
    const aiRes = await aiServiceProxy.startOrchestration({
      executionId,
      workspaceId: targetWorkspaceId,
      userId,
      request: cleanRequest,
      enabledAgents,
      maxSteps: maxSteps ?? 12,
      maxRevisions: maxRevisions ?? 1,
      asyncMode: true,
    });

    if (!aiRes.success) {
      execDoc.status = 'failed';
      execDoc.error = aiRes.error || 'Failed to launch LangGraph orchestration.';
      execDoc.completedAt = new Date();
      await execDoc.save();
      return res.status(503).json({
        success: false,
        error: { message: execDoc.error },
      });
    }

    startBackgroundSync(executionId, userName);

    return res.status(201).json({
      success: true,
      data: formatExecution(execDoc),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function listOrchestrationExecutions(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    const workspaceId = (req.query.workspaceId as string) || req.user?.activeWorkspaceId || '';

    const access = await verifyWorkspaceAccess(workspaceId, userId);
    if (!access.allowed || !userId) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const executions = await AgentExecutionModel.find({
      workspaceId,
      userId,
    })
      .sort({ createdAt: -1 })
      .limit(40);

    return res.json({
      success: true,
      data: executions.map(formatExecution),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getOrchestrationExecution(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    const { executionId } = req.params;

    const execDoc = await AgentExecutionModel.findOne({ executionId });
    if (!execDoc) {
      return res.status(404).json({ success: false, error: { message: 'Execution not found.' } });
    }

    if (execDoc.userId !== userId) {
      return res.status(403).json({ success: false, error: { message: 'Access denied.' } });
    }

    const access = await verifyWorkspaceAccess(execDoc.workspaceId, userId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    // On-demand sync if still running
    let latestDoc = execDoc;
    if (['queued', 'running'].includes(execDoc.status)) {
      const pollRes = await aiServiceProxy.getOrchestrationStatus(executionId);
      if (pollRes.success && pollRes.execution) {
        latestDoc = await applySnapshotToExecution(execDoc, pollRes.execution, req.user?.name || 'User');
      }
    }

    return res.json({
      success: true,
      data: formatExecution(latestDoc),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getOrchestrationActivities(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    const { executionId } = req.params;

    const execDoc = await AgentExecutionModel.findOne({ executionId });
    if (!execDoc) {
      return res.status(404).json({ success: false, error: { message: 'Execution not found.' } });
    }

    if (execDoc.userId !== userId) {
      return res.status(403).json({ success: false, error: { message: 'Access denied.' } });
    }

    const access = await verifyWorkspaceAccess(execDoc.workspaceId, userId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    return res.json({
      success: true,
      data: {
        executionId: execDoc.executionId,
        status: execDoc.status,
        currentAgent: execDoc.currentAgent,
        activities: execDoc.activities || [],
        toolCalls: execDoc.toolCalls || [],
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function cancelOrchestrationExecution(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    const { executionId } = req.params;

    const execDoc = await AgentExecutionModel.findOne({ executionId });
    if (!execDoc) {
      return res.status(404).json({ success: false, error: { message: 'Execution not found.' } });
    }

    if (execDoc.userId !== userId) {
      return res.status(403).json({ success: false, error: { message: 'Access denied.' } });
    }

    const access = await verifyWorkspaceAccess(execDoc.workspaceId, userId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    if (['completed', 'failed', 'cancelled'].includes(execDoc.status)) {
      return res.json({
        success: true,
        data: formatExecution(execDoc),
      });
    }

    await aiServiceProxy.cancelOrchestration(executionId);

    execDoc.status = 'cancelled';
    execDoc.currentAgent = '';
    execDoc.error = 'Execution cancelled by user.';
    execDoc.completedAt = new Date();
    execDoc.activities.push({
      agentId: 'orchestrator',
      agentName: 'LangGraph Orchestrator',
      action: 'execution_cancelled',
      status: 'cancelled',
      summary: 'Execution safely cancelled by user.',
      timestamp: new Date().toISOString(),
    });
    await execDoc.save();

    await ActivityModel.create({
      workspaceId: execDoc.workspaceId,
      userId,
      userName: req.user?.name || 'User',
      actionType: 'agent_task_dispatched',
      entityType: 'agent',
      entityId: execDoc.executionId,
      entityTitle: 'Multi-Agent Execution Cancelled',
      description: `Cancelled orchestration "${execDoc.request.slice(0, 60)}".`,
    });

    return res.json({
      success: true,
      data: formatExecution(execDoc),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getOrchestrationCheckpoint(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    const { executionId } = req.params;

    const execDoc = await AgentExecutionModel.findOne({ executionId });
    if (!execDoc) {
      return res.status(404).json({ success: false, error: { message: 'Execution not found.' } });
    }
    if (execDoc.userId !== userId) {
      return res.status(403).json({ success: false, error: { message: 'Access denied.' } });
    }
    const access = await verifyWorkspaceAccess(execDoc.workspaceId, userId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const ckptRes = await aiServiceProxy.getOrchestrationCheckpoint(executionId);
    return res.json({
      success: true,
      data: ckptRes.checkpoint || {
        execution_id: executionId,
        exists: false,
        resumable: false,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function resumeOrchestrationExecution(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';
    const { executionId } = req.params;
    const waitForCompletion = Boolean(req.body?.waitForCompletion);

    const execDoc = await AgentExecutionModel.findOne({ executionId });
    if (!execDoc) {
      return res.status(404).json({ success: false, error: { message: 'Execution not found.' } });
    }
    if (execDoc.userId !== userId) {
      return res.status(403).json({ success: false, error: { message: 'Access denied.' } });
    }
    const access = await verifyWorkspaceAccess(execDoc.workspaceId, userId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    if (execDoc.status === 'cancelled') {
      return res.status(400).json({
        success: false,
        error: { message: 'Cancelled executions cannot be resumed.' },
      });
    }
    if (execDoc.status === 'completed') {
      return res.json({ success: true, data: formatExecution(execDoc) });
    }

    const aiRes = await aiServiceProxy.resumeOrchestration(executionId, !waitForCompletion);
    if (!aiRes.success || !aiRes.execution) {
      return res.status(400).json({
        success: false,
        error: { message: aiRes.error || 'Failed to resume execution from checkpoint.' },
      });
    }

    execDoc.status = 'running';
    execDoc.error = null;
    execDoc.interruptedAt = null;
    await execDoc.save();

    const updated = await applySnapshotToExecution(execDoc, aiRes.execution, userName);
    if (!waitForCompletion && ['queued', 'running'].includes(updated.status)) {
      startBackgroundSync(executionId, userName);
    }

    return res.json({
      success: true,
      data: formatExecution(updated),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

/**
 * Called at Express server startup to safely reconcile any orphaned multi-agent runs
 * that were active before a process restart without triggering duplicate executions.
 */
export async function recoverInterruptedAgentExecutions(): Promise<number> {
  try {
    const stale = await AgentExecutionModel.find({
      status: { $in: ['queued', 'running'] },
    });

    let recovered = 0;
    for (const execDoc of stale) {
      // Check Python AI service snapshot if available
      const statusRes = await aiServiceProxy.getOrchestrationStatus(execDoc.executionId);
      if (statusRes.success && statusRes.execution) {
        const snap = statusRes.execution;
        if (['completed', 'failed', 'cancelled'].includes(snap.status)) {
          await applySnapshotToExecution(execDoc, snap, 'System');
          recovered++;
          continue;
        }
      }

      const ckptRes = await aiServiceProxy.getOrchestrationCheckpoint(execDoc.executionId);
      const resumable = Boolean(ckptRes.checkpoint?.resumable);
      execDoc.status = 'interrupted';
      execDoc.currentAgent = '';
      execDoc.interruptedAt = new Date();
      execDoc.checkpointAvailable = resumable;
      execDoc.error = resumable
        ? 'Execution interrupted by server restart. Persistent LangGraph checkpoint available to resume.'
        : 'Execution interrupted by server restart.';
      execDoc.activities.push({
        agentId: 'orchestrator',
        agentName: 'LangGraph Orchestrator',
        action: 'execution_interrupted',
        status: 'interrupted',
        summary: execDoc.error,
        timestamp: new Date().toISOString(),
      });
      await execDoc.save();
      recovered++;
    }
    return recovered;
  } catch (err: any) {
    console.warn('[AgentRecovery] Warning:', err.message);
    return 0;
  }
}
