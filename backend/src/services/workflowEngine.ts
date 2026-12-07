import crypto from 'crypto';
import mongoose from 'mongoose';
import {
  WorkflowModel,
  IWorkflow,
  IWorkflowStage,
  IWorkflowCondition,
} from '../models/Workflow.ts';
import {
  WorkflowExecutionModel,
  IWorkflowExecutionRecord,
  IWorkflowStepExecutionState,
} from '../models/WorkflowExecution.ts';
import { ApprovalRequestModel, IApprovalRequest } from '../models/ApprovalRequest.ts';
import { ReportModel } from '../models/Report.ts';
import { ActivityModel } from '../models/Activity.ts';
import { aiServiceProxy } from './aiServiceProxy.ts';

const activeWorkflowRuns = new Set<string>();

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function evaluateCondition(
  condition: IWorkflowCondition | undefined,
  contextData: Record<string, any>
): boolean {
  if (!condition || !condition.field) return true;

  let actual: any;
  switch (condition.field) {
    case 'sourcesCount':
      actual = Array.isArray(contextData.sources) ? contextData.sources.length : 0;
      break;
    case 'reviewerApproved':
      actual = contextData.reviewSummary?.approved ?? true;
      break;
    case 'hasMetrics':
      actual =
        (Array.isArray(contextData.pendingReport?.metrics) && contextData.pendingReport.metrics.length > 0) ||
        Object.keys(contextData.analyticalComputations || {}).length > 0;
      break;
    case 'hasAnalysis':
      actual = Boolean(contextData.analysisSummary);
      break;
    case 'lastOutputContains':
      actual = String(contextData.lastOutputText || '');
      break;
    default:
      actual = contextData[condition.field];
  }

  const target = condition.value;
  switch (condition.operator) {
    case 'gt':
      return Number(actual || 0) > Number(target || 0);
    case 'gte':
      return Number(actual || 0) >= Number(target || 0);
    case 'lt':
      return Number(actual || 0) < Number(target || 0);
    case 'lte':
      return Number(actual || 0) <= Number(target || 0);
    case 'eq':
      return String(actual) === String(target);
    case 'neq':
      return String(actual) !== String(target);
    case 'contains':
      return String(actual || '').toLowerCase().includes(String(target || '').toLowerCase());
    case 'truthy':
    default:
      return Boolean(actual);
  }
}

async function syncWorkflowHistorySnapshot(execDoc: IWorkflowExecutionRecord) {
  try {
    if (!mongoose.Types.ObjectId.isValid(execDoc.workflowId)) return;
    const wf = await WorkflowModel.findById(execDoc.workflowId);
    if (!wf) return;

    const stageResults: Record<string, any> = {};
    for (const st of execDoc.stepStates) {
      stageResults[st.stageId] = {
        status: st.status,
        outputSummary: st.outputSummary,
        branchTaken: st.branchTaken,
        error: st.error,
        attempts: st.attempts,
        durationMs: st.durationMs,
        completedAt: st.completedAt,
      };
      const stageDef = wf.stages.find((s: any) => s.id === st.stageId);
      if (stageDef) {
        if (st.status === 'running') stageDef.status = 'in_progress';
        else if (st.status === 'cancelled') stageDef.status = 'skipped';
        else stageDef.status = st.status as any;
        if (st.outputSummary) stageDef.lastOutput = st.outputSummary;
      }
    }

    const histIdx = wf.executionHistory.findIndex(
      (h: any) => h.executionId === execDoc.executionId
    );
    const histEntry = {
      executionId: execDoc.executionId,
      startedAt: execDoc.startedAt,
      completedAt: execDoc.completedAt || undefined,
      triggeredBy: execDoc.triggeredBy,
      status: execDoc.status,
      currentStageId: execDoc.currentStageId,
      stageResults,
    };

    if (histIdx >= 0) {
      wf.executionHistory[histIdx] = histEntry as any;
    } else {
      wf.executionHistory.unshift(histEntry as any);
      if (wf.executionHistory.length > 25) {
        wf.executionHistory = wf.executionHistory.slice(0, 25);
      }
    }

    const isRecurringSchedule =
      wf.triggerType === 'scheduled' &&
      wf.triggerConfig?.schedule?.recurrence &&
      wf.triggerConfig.schedule.recurrence !== 'once';

    if (execDoc.status === 'completed') {
      wf.status = isRecurringSchedule ? 'active' : 'completed';
    } else if (execDoc.status === 'paused' || execDoc.status === 'waiting_approval') {
      wf.status = 'paused';
    } else if (execDoc.status === 'running') {
      wf.status = 'active';
    }

    await wf.save();
  } catch (err: any) {
    console.warn('[WorkflowEngine] Failed syncing workflow history:', err.message);
  }
}

async function createReportFromContext(
  execDoc: IWorkflowExecutionRecord,
  approvalDoc?: IApprovalRequest
) {
  const pending = execDoc.contextData?.pendingReport || {};
  const title =
    pending.title ||
    execDoc.triggerContext?.reportTitle ||
    `${execDoc.workflowName} — BI Report`;
  const content =
    pending.content ||
    execDoc.contextData?.draftReport ||
    execDoc.contextData?.lastOutputText ||
    `# ${title}\n\nSynthesized by workflow "${execDoc.workflowName}".`;

  const report = await ReportModel.create({
    workspaceId: execDoc.workspaceId,
    title,
    category: pending.category || 'workflow_output',
    format: 'markdown',
    status: 'ready',
    summary:
      pending.executiveSummary ||
      execDoc.contextData?.analysisSummary?.slice(0, 240) ||
      `Executive BI report generated by workflow "${execDoc.workflowName}".`,
    executiveSummary: pending.executiveSummary || '',
    keyFindings: pending.keyFindings || [],
    metrics: pending.metrics || [],
    revenueComparisons: pending.revenueComparisons || [],
    growthCalculations: pending.growthCalculations || [],
    trendsAndAnomalies: pending.trendsAndAnomalies || [],
    recommendations: pending.recommendations || [],
    unavailableInformation: pending.unavailableInformation || [],
    sources: pending.sources || execDoc.contextData?.sources || [],
    dateRange: execDoc.triggerContext?.dateRange || pending.dateRange || '',
    workflowId: execDoc.workflowId,
    workflowExecutionId: execDoc.executionId,
    approvalId: approvalDoc?.approvalId || '',
    createdBy: approvalDoc?.decisionBy || execDoc.userId,
    authorAgentId: 'agent_report_01',
    content,
  });

  await ActivityModel.create({
    workspaceId: execDoc.workspaceId,
    userId: approvalDoc?.decisionBy || execDoc.userId,
    userName: approvalDoc?.decisionByName || execDoc.userName,
    actionType: 'report_generated',
    entityType: 'report',
    entityId: report._id.toString(),
    entityTitle: report.title,
    description: `Saved business intelligence report "${report.title}" from workflow "${execDoc.workflowName}".`,
  });

  return report;
}

async function executeSingleStage(
  execDoc: IWorkflowExecutionRecord,
  stage: IWorkflowStage
): Promise<{
  summary: string;
  data?: Record<string, any>;
  sources?: any[];
  toolCalls?: any[];
  branchTaken?: 'true' | 'false';
  pauseForApproval?: { actionType: string; proposedAction: string };
}> {
  const ctx = execDoc.contextData || {};
  const triggerPrompt =
    execDoc.triggerContext?.request ||
    execDoc.triggerContext?.documentTitle ||
    execDoc.workflowName;
  const stepPrompt =
    stage.config?.prompt ||
    stage.description ||
    `${stage.name} for ${triggerPrompt}`;

  if (stage.stepType === 'condition') {
    const passed = evaluateCondition(stage.condition, ctx);
    return {
      summary: `Condition evaluated (${stage.condition?.field || 'default'} ${stage.condition?.operator || 'truthy'}): ${passed ? 'TRUE branch' : 'FALSE branch'}.`,
      branchTaken: passed ? 'true' : 'false',
      data: { passed, condition: stage.condition },
    };
  }

  if (stage.stepType === 'human_approval') {
    const reportPreview = ctx.pendingReport || {};
    return {
      summary: `Awaiting human approval for "${stage.name}".`,
      pauseForApproval: {
        actionType: stage.config?.actionType || 'publish_executive_report',
        proposedAction:
          stage.config?.proposedAction ||
          `Approve & publish "${reportPreview.title || `${execDoc.workflowName} Report`}" to Reports Dashboard.`,
      },
    };
  }

  if (stage.stepType === 'rag_retrieval') {
    const query =
      stage.config?.query ||
      execDoc.triggerContext?.query ||
      execDoc.triggerContext?.documentTitle ||
      execDoc.workflowName;
    const topK = Number(stage.config?.topK || 6);
    const ragRes = await aiServiceProxy.queryKnowledgeBase({
      workspaceId: execDoc.workspaceId,
      query,
      topK,
    });
    if (!ragRes.success) {
      throw new Error(ragRes.error || 'Knowledge-base retrieval failed.');
    }
    const results = ragRes.results || [];
    const normalizedSources = results.map((r: any, idx: number) => ({
      documentId: r.metadata?.document_id || '',
      filename: r.metadata?.filename || `Document ${idx + 1}`,
      page_number: r.metadata?.page_number,
      chunk_index: r.metadata?.chunk_index,
      score: r.score,
      snippet: String(r.content || '').slice(0, 240),
    }));
    const evidenceText = results
      .map(
        (r: any, idx: number) =>
          `[Source ${idx + 1}: ${r.metadata?.filename || 'Document'}${r.metadata?.page_number ? `, Page ${r.metadata.page_number}` : ''}]\n${r.content || ''}`
      )
      .join('\n\n');

    ctx.sources = normalizedSources;
    ctx.evidenceText = evidenceText;
    ctx.lastOutputText = evidenceText.slice(0, 1500);
    execDoc.contextData = ctx;
    execDoc.markModified('contextData');

    return {
      summary: `Retrieved ${results.length} grounded knowledge chunk(s) from ChromaDB.`,
      sources: normalizedSources,
      data: { chunkCount: results.length, query },
    };
  }

  if (stage.stepType === 'data_analysis') {
    const analystRes = await aiServiceProxy.executeSingleAgent({
      agentType: 'agent_analyst_01',
      taskId: `${execDoc.executionId}_${stage.id}`,
      description: stepPrompt,
      workspaceId: execDoc.workspaceId,
      context: {
        research_summary: ctx.researchSummary || triggerPrompt,
        evidence_text: ctx.evidenceText || '',
        document_title: execDoc.triggerContext?.documentTitle || '',
      },
    });
    if (!analystRes.success || !analystRes.result) {
      throw new Error(analystRes.error || 'Data analysis agent step failed.');
    }
    const resObj = analystRes.result;
    if (resObj.status === 'failed') {
      throw new Error(resObj.error_message || 'Data Analyst Agent reported failure.');
    }
    const summaryText = resObj.result_data?.summary || resObj.output_text || 'Analysis completed.';
    const computations = resObj.result_data?.computations || {};
    ctx.analysisSummary = summaryText;
    ctx.analyticalComputations = computations;
    ctx.lastOutputText = summaryText;
    execDoc.contextData = ctx;
    execDoc.markModified('contextData');

    return {
      summary: summaryText.slice(0, 400),
      toolCalls: resObj.result_data?.tool_calls || [],
      data: { computations, summary: summaryText },
    };
  }

  if (stage.stepType === 'report_generation') {
    const reportTitle =
      stage.config?.reportTitle ||
      execDoc.triggerContext?.reportTitle ||
      `${execDoc.workflowName} (${execDoc.triggerContext?.documentTitle || new Date().toISOString().slice(0, 10)})`;
    const category = stage.config?.category || 'workflow_output';
    const sourceContext = [
      ctx.researchSummary ? `Research Summary:\n${ctx.researchSummary}` : '',
      ctx.analysisSummary ? `Data Analysis Summary:\n${ctx.analysisSummary}` : '',
      ctx.evidenceText ? `Retrieved Evidence:\n${ctx.evidenceText.slice(0, 4000)}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const synth = await aiServiceProxy.synthesizeReport({
      workspaceId: execDoc.workspaceId,
      title: reportTitle,
      category,
      prompt: stepPrompt,
      sourceContext,
      dateRange: execDoc.triggerContext?.dateRange || '',
    });
    if (!synth.success || !synth.report) {
      throw new Error(synth.error || 'Report synthesis failed.');
    }
    const structured = synth.report;
    ctx.pendingReport = {
      title: reportTitle,
      category,
      ...structured,
    };
    ctx.draftReport = structured.content || '';
    if ((!ctx.sources || ctx.sources.length === 0) && Array.isArray(structured.sources)) {
      ctx.sources = structured.sources;
    }
    ctx.lastOutputText = structured.executiveSummary || structured.content || '';
    execDoc.contextData = ctx;
    execDoc.markModified('contextData');

    return {
      summary: `Synthesized report "${reportTitle}" (${(structured.metrics || []).length} KPI metrics, ${(structured.sources || []).length} citations).`,
      sources: structured.sources || [],
      data: {
        reportTitle,
        executiveSummary: structured.executiveSummary,
        metricsCount: (structured.metrics || []).length,
        unavailableCount: (structured.unavailableInformation || []).length,
      },
    };
  }

  // Default: 'agent_task' (or multi-agent orchestrate mode)
  if (stage.config?.orchestrate) {
    const orch = await aiServiceProxy.startOrchestration({
      workspaceId: execDoc.workspaceId,
      userId: execDoc.userId,
      request: stepPrompt,
      asyncMode: false,
    });
    if (!orch.success || !orch.execution) {
      throw new Error(orch.error || 'Multi-agent orchestration step failed.');
    }
    const snap = orch.execution;
    if (snap.status === 'failed') {
      throw new Error(snap.error || 'Orchestration step failed.');
    }
    ctx.researchSummary = snap.plan?.summary || ctx.researchSummary || '';
    ctx.analyticalComputations = snap.analytical_computations || ctx.analyticalComputations || {};
    ctx.reviewSummary = snap.review_summary || ctx.reviewSummary;
    ctx.sources = snap.sources?.length ? snap.sources : ctx.sources || [];
    ctx.draftReport = snap.final_response || ctx.draftReport || '';
    ctx.lastOutputText = snap.final_response || '';
    execDoc.contextData = ctx;
    execDoc.markModified('contextData');
    return {
      summary: (snap.final_response || 'Multi-agent pipeline completed.').slice(0, 400),
      sources: snap.sources || [],
      toolCalls: snap.tool_calls || [],
      data: { orchestrationExecutionId: snap.execution_id },
    };
  }

  const singleRes = await aiServiceProxy.executeSingleAgent({
    agentType: stage.agentId || 'agent_planning_01',
    taskId: `${execDoc.executionId}_${stage.id}`,
    description: stepPrompt,
    workspaceId: execDoc.workspaceId,
    context: {
      request: triggerPrompt,
      research_summary: ctx.researchSummary || '',
      evidence_text: ctx.evidenceText || '',
      analysis_summary: ctx.analysisSummary || '',
      analytical_results: {
        summary: ctx.analysisSummary || '',
        computations: ctx.analyticalComputations || {},
      },
      draft_report: ctx.draftReport || ctx.pendingReport?.content || '',
      document_title: execDoc.triggerContext?.documentTitle || '',
    },
  });

  if (!singleRes.success || !singleRes.result) {
    throw new Error(singleRes.error || `Agent ${stage.agentId} execution failed.`);
  }
  const agentOut = singleRes.result;
  if (agentOut.status === 'failed') {
    throw new Error(agentOut.error_message || `Agent ${stage.agentId} failed.`);
  }

  const outText = agentOut.output_text || 'Stage completed.';
  if (stage.agentId === 'agent_research_01') {
    ctx.researchSummary = outText;
    if (agentOut.result_data?.evidence_text) ctx.evidenceText = agentOut.result_data.evidence_text;
    if (Array.isArray(agentOut.result_data?.sources)) ctx.sources = agentOut.result_data.sources;
  } else if (stage.agentId === 'agent_planning_01') {
    ctx.plan = agentOut.result_data?.plan || agentOut.result_data;
  } else if (stage.agentId === 'agent_analyst_01') {
    ctx.analysisSummary = outText;
    ctx.analyticalComputations = agentOut.result_data?.computations || {};
  } else if (stage.agentId === 'agent_report_01') {
    ctx.draftReport = outText;
  } else if (stage.agentId === 'agent_reviewer_01') {
    ctx.reviewSummary = agentOut.result_data?.review || {
      approved: true,
      feedback: outText,
    };
  }
  ctx.lastOutputText = outText;
  execDoc.contextData = ctx;
  execDoc.markModified('contextData');

  return {
    summary: outText.slice(0, 400),
    sources: agentOut.result_data?.sources || [],
    toolCalls: agentOut.result_data?.tool_calls || [],
    data: agentOut.result_data || {},
  };
}

async function runWorkflowLoop(executionId: string) {
  if (activeWorkflowRuns.has(executionId)) return;
  activeWorkflowRuns.add(executionId);

  try {
    const execDoc = await WorkflowExecutionModel.findOne({ executionId });
    if (!execDoc) return;

    const wf = await WorkflowModel.findById(execDoc.workflowId);
    if (!wf) {
      execDoc.status = 'failed';
      execDoc.error = 'Parent workflow no longer exists.';
      execDoc.completedAt = new Date();
      await execDoc.save();
      return;
    }

    const sortedStages = [...wf.stages].sort((a, b) => a.order - b.order);
    const stageById = new Map<string, IWorkflowStage>(
      sortedStages.map((s) => [s.id, s])
    );

    // Determine starting stage index (either first pending/paused/failed-reset stage or currentStageId)
    let cursorIdx = execDoc.stepStates.findIndex((s: IWorkflowStepExecutionState) =>
      ['pending', 'running', 'paused', 'interrupted'].includes(s.status)
    );
    if (cursorIdx === -1) {
      // All steps already completed
      if (!execDoc.generatedReportId && execDoc.contextData?.pendingReport) {
        const hasApproval = sortedStages.some(
          (s) => s.stepType === 'human_approval' || s.requiresApproval
        );
        if (!hasApproval) {
          const rep = await createReportFromContext(execDoc);
          execDoc.generatedReportId = rep._id.toString();
        }
      }
      execDoc.status = 'completed';
      execDoc.completedAt = new Date();
      await execDoc.save();
      await syncWorkflowHistorySnapshot(execDoc);
      return;
    }

    const visited = new Set<string>();

    while (cursorIdx >= 0 && cursorIdx < sortedStages.length) {
      // Reload fresh state to honor external pause/cancel flags
      const fresh = await WorkflowExecutionModel.findOne({ executionId });
      if (!fresh) break;

      if (['completed', 'failed', 'waiting_approval'].includes(fresh.status)) {
        return;
      }

      if (fresh.cancelRequested || fresh.status === 'cancelled') {
        fresh.status = 'cancelled';
        fresh.completedAt = new Date();
        for (const st of fresh.stepStates) {
          if (st.status === 'pending' || st.status === 'running') {
            st.status = 'cancelled';
          }
        }
        await fresh.save();
        await syncWorkflowHistorySnapshot(fresh);
        return;
      }

      if (fresh.pauseRequested) {
        fresh.status = 'paused';
        fresh.pauseRequested = false;
        await fresh.save();
        await syncWorkflowHistorySnapshot(fresh);
        return;
      }

      const stage = sortedStages[cursorIdx];
      const stepState = fresh.stepStates.find((s: IWorkflowStepExecutionState) => s.stageId === stage.id);
      if (!stepState) {
        cursorIdx++;
        continue;
      }

      // Cycle protection for conditional routing
      if (visited.has(stage.id) && stepState.status === 'completed') {
        break;
      }
      visited.add(stage.id);

      if (stepState.status === 'completed' || stepState.status === 'skipped') {
        cursorIdx++;
        continue;
      }

      // If regular stage has requiresApproval gate before execution
      if (
        stage.requiresApproval &&
        stage.stepType !== 'human_approval' &&
        !fresh.contextData?.approvedStages?.[stage.id]
      ) {
        await pauseForApprovalGate(fresh, stage, {
          actionType: stage.config?.actionType || 'stage_execution',
          proposedAction:
            stage.config?.proposedAction ||
            `Approve stage "${stage.name}" before execution proceeds.`,
        });
        return;
      }

      const startedAt = new Date();
      fresh.status = 'running';
      fresh.currentStageId = stage.id;
      stepState.status = 'running';
      stepState.startedAt = startedAt;
      stepState.error = null;
      await fresh.save();
      await syncWorkflowHistorySnapshot(fresh);

      const maxRetries = stage.retryPolicy?.maxRetries ?? 1;
      const backoffMs = stage.retryPolicy?.backoffMs ?? 600;
      let succeeded = false;
      let lastError: string | null = null;
      let stageResult: Awaited<ReturnType<typeof executeSingleStage>> | null = null;

      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        stepState.attempts = attempt + 1;
        try {
          stageResult = await executeSingleStage(fresh, stage);
          succeeded = true;
          break;
        } catch (err: any) {
          lastError = err?.message || 'Stage execution error';
          if (attempt < maxRetries) {
            await sleep(backoffMs * (attempt + 1));
          }
        }
      }

      if (!succeeded || !stageResult) {
        stepState.status = 'failed';
        stepState.completedAt = new Date();
        stepState.durationMs = Date.now() - startedAt.getTime();
        stepState.error = lastError;
        fresh.status = 'failed';
        fresh.error = `Stage "${stage.name}" failed: ${lastError}`;
        fresh.completedAt = new Date();
        await fresh.save();
        await syncWorkflowHistorySnapshot(fresh);
        return;
      }

      const preWriteCheck = await WorkflowExecutionModel.findOne({ executionId });
      if (
        !preWriteCheck ||
        preWriteCheck.cancelRequested ||
        ['cancelled', 'completed'].includes(preWriteCheck.status)
      ) {
        return;
      }

      if (stageResult.pauseForApproval) {
        await pauseForApprovalGate(fresh, stage, stageResult.pauseForApproval);
        return;
      }

      stepState.status = 'completed';
      stepState.completedAt = new Date();
      stepState.durationMs = Date.now() - startedAt.getTime();
      stepState.outputSummary = stageResult.summary;
      stepState.outputData = stageResult.data || {};
      if (stageResult.sources) stepState.sources = stageResult.sources;
      if (stageResult.toolCalls) stepState.toolCalls = stageResult.toolCalls;
      if (stageResult.branchTaken) stepState.branchTaken = stageResult.branchTaken;
      await fresh.save();
      await syncWorkflowHistorySnapshot(fresh);

      // Conditional jump routing
      if (stage.stepType === 'condition' && stage.condition) {
        const targetId =
          stageResult.branchTaken === 'true'
            ? stage.condition.trueNextStageId
            : stage.condition.falseNextStageId;
        if (targetId && stageById.has(targetId)) {
          const targetIdx = sortedStages.findIndex((s) => s.id === targetId);
          if (targetIdx > cursorIdx) {
            for (let k = cursorIdx + 1; k < targetIdx; k++) {
              const skippedStep = fresh.stepStates.find(
                (s: IWorkflowStepExecutionState) => s.stageId === sortedStages[k].id
              );
              if (skippedStep && skippedStep.status === 'pending') {
                skippedStep.status = 'skipped';
                skippedStep.outputSummary = `Skipped by condition branch (${stageResult.branchTaken}).`;
              }
            }
            await fresh.save();
          }
          cursorIdx = targetIdx;
          continue;
        }
      }

      cursorIdx++;
    }

    // Finalize execution cleanly
    const finalDoc = await WorkflowExecutionModel.findOne({ executionId });
    if (!finalDoc) return;
    if (finalDoc.status !== 'completed' && !['cancelled', 'paused', 'waiting_approval', 'failed'].includes(finalDoc.status)) {
      if (!finalDoc.generatedReportId && finalDoc.contextData?.pendingReport) {
        const hasApproval = sortedStages.some(
          (s) => s.stepType === 'human_approval' || s.requiresApproval
        );
        if (!hasApproval) {
          const rep = await createReportFromContext(finalDoc);
          finalDoc.generatedReportId = rep._id.toString();
        }
      }
      finalDoc.status = 'completed';
      finalDoc.completedAt = new Date();
      await finalDoc.save();
      await syncWorkflowHistorySnapshot(finalDoc);
    }
  } catch (err: any) {
    console.error('[WorkflowEngine] Unhandled loop error:', err.message);
    await WorkflowExecutionModel.findOneAndUpdate(
      { executionId },
      {
        $set: {
          status: 'failed',
          error: err.message,
          completedAt: new Date(),
        },
      }
    );
  } finally {
    activeWorkflowRuns.delete(executionId);
  }
}

async function pauseForApprovalGate(
  execDoc: IWorkflowExecutionRecord,
  stage: IWorkflowStage,
  gateInfo: { actionType: string; proposedAction: string }
) {
  const approvalId = `appr_${crypto.randomBytes(6).toString('hex')}`;
  const pendingReport = execDoc.contextData?.pendingReport || {};

  await ApprovalRequestModel.create({
    approvalId,
    workspaceId: execDoc.workspaceId,
    workflowId: execDoc.workflowId,
    workflowName: execDoc.workflowName,
    executionId: execDoc.executionId,
    stageId: stage.id,
    stageName: stage.name,
    requestedBy: execDoc.userId,
    requestedByName: execDoc.userName,
    actionType: gateInfo.actionType,
    proposedAction: gateInfo.proposedAction,
    evidence: {
      summary:
        pendingReport.executiveSummary ||
        execDoc.contextData?.analysisSummary ||
        execDoc.contextData?.researchSummary ||
        execDoc.contextData?.lastOutputText ||
        '',
      reportTitle: pendingReport.title || `${execDoc.workflowName} Report`,
      reportContent: pendingReport.content || execDoc.contextData?.draftReport || '',
      structuredReport: pendingReport,
      metrics: pendingReport.metrics || [],
      sources: pendingReport.sources || execDoc.contextData?.sources || [],
      reviewSummary: execDoc.contextData?.reviewSummary || null,
    },
    status: 'pending',
  });

  const stepState = execDoc.stepStates.find((s) => s.stageId === stage.id);
  if (stepState) {
    stepState.status = 'waiting_approval';
    stepState.startedAt = stepState.startedAt || new Date();
    stepState.outputSummary = `Waiting for human approval (${approvalId}).`;
  }
  execDoc.status = 'waiting_approval';
  execDoc.currentStageId = stage.id;
  execDoc.approvalId = approvalId;
  await execDoc.save();
  await syncWorkflowHistorySnapshot(execDoc);
}

export async function startWorkflowExecution(params: {
  workflow: IWorkflow;
  userId: string;
  userName: string;
  triggeredBy: 'manual' | 'scheduled' | 'document_uploaded' | 'user_request' | 'webhook';
  triggerContext?: Record<string, any>;
  waitForInitialStage?: boolean;
}): Promise<IWorkflowExecutionRecord> {
  const { workflow, userId, userName, triggeredBy, triggerContext = {} } = params;
  const workflowId = workflow._id.toString();

  // Duplicate manual double-click prevention
  if (triggeredBy === 'manual') {
    const cutoff = new Date(Date.now() - 2000);
    const dup = await WorkflowExecutionModel.findOne({
      workflowId,
      userId,
      triggeredBy: 'manual',
      status: { $in: ['queued', 'running'] },
      createdAt: { $gte: cutoff },
    });
    if (dup) {
      throw new Error('DUPLICATE_EXECUTION: Workflow execution was just started.');
    }
  }

  const executionId = `wfexec_${crypto.randomBytes(6).toString('hex')}`;
  const sortedStages = [...workflow.stages].sort((a, b) => a.order - b.order);

  const stepStates: IWorkflowStepExecutionState[] = sortedStages.map((s) => ({
    stageId: s.id,
    stageName: s.name,
    stepType: s.stepType || (s.requiresApproval ? 'human_approval' : 'agent_task'),
    agentId: s.agentId,
    order: s.order,
    status: 'pending',
    attempts: 0,
    outputSummary: '',
    outputData: {},
    sources: [],
    toolCalls: [],
    error: null,
  }));

  const execDoc = await WorkflowExecutionModel.create({
    executionId,
    workflowId,
    workflowName: workflow.name,
    workspaceId: workflow.workspaceId,
    userId,
    userName,
    triggeredBy,
    triggerContext,
    status: 'running',
    currentStageId: sortedStages[0]?.id || '',
    stepStates,
    contextData: {},
    startedAt: new Date(),
  });

  await syncWorkflowHistorySnapshot(execDoc);

  await ActivityModel.create({
    workspaceId: workflow.workspaceId,
    userId,
    userName,
    actionType: 'workflow_executed',
    entityType: 'workflow',
    entityId: workflowId,
    entityTitle: workflow.name,
    description: `Started workflow execution ${executionId} via ${triggeredBy} trigger.`,
    metadata: { executionId, triggeredBy },
  });

  // Launch background execution loop asynchronously
  setImmediate(() => {
    void runWorkflowLoop(executionId);
  });

  return execDoc;
}

export async function handleApprovalDecision(params: {
  approvalId: string;
  decision: 'approved' | 'rejected';
  comment?: string;
  userId: string;
  userName: string;
}): Promise<{ approval: IApprovalRequest; execution: IWorkflowExecutionRecord | null; report: any | null }> {
  const { approvalId, decision, comment, userId, userName } = params;

  const updatedApproval = await ApprovalRequestModel.findOneAndUpdate(
    { approvalId, status: 'pending' },
    {
      $set: {
        status: decision,
        decisionBy: userId,
        decisionByName: userName,
        decisionComment: comment?.trim() || '',
        decidedAt: new Date(),
      },
    },
    { new: true }
  );

  if (!updatedApproval) {
    throw new Error('APPROVAL_NOT_PENDING: Approval request does not exist or has already been decided.');
  }

  const execDoc = await WorkflowExecutionModel.findOne({
    executionId: updatedApproval.executionId,
  });

  let createdReport: any = null;

  if (execDoc) {
    const stepState = execDoc.stepStates.find((s: IWorkflowStepExecutionState) => s.stageId === updatedApproval.stageId);

    if (decision === 'approved') {
      execDoc.contextData = {
        ...(execDoc.contextData || {}),
        approvedStages: {
          ...(execDoc.contextData?.approvedStages || {}),
          [updatedApproval.stageId]: {
            approvalId,
            decisionBy: userId,
            decisionByName: userName,
            comment: comment?.trim() || '',
            decidedAt: new Date().toISOString(),
          },
        },
      };
      execDoc.markModified('contextData');

      const isGateOnlyStep = !stepState || stepState.stepType === 'human_approval';
      if (stepState) {
        if (isGateOnlyStep) {
          stepState.status = 'completed';
          stepState.completedAt = new Date();
          stepState.outputSummary = `Approved by ${userName}${comment ? `: "${comment}"` : ''}.`;
          stepState.outputData = { approvalId, decision: 'approved', comment };
        } else {
          // Stage had requiresApproval=true before running its action; mark pending so loop executes it now
          stepState.status = 'pending';
          stepState.outputSummary = `Pre-execution approval granted by ${userName}.`;
        }
      }

      // If a pending report exists from workflow execution, persist it upon approval
      if (execDoc.contextData?.pendingReport || execDoc.contextData?.draftReport) {
        createdReport = await createReportFromContext(execDoc, updatedApproval);
        execDoc.generatedReportId = createdReport._id.toString();
        updatedApproval.createdReportId = createdReport._id.toString();
        await updatedApproval.save();
      }

      const hasRemainingSteps = execDoc.stepStates.some((s: IWorkflowStepExecutionState) =>
        ['pending', 'running', 'paused', 'waiting_approval'].includes(s.status)
      );

      if (!hasRemainingSteps) {
        execDoc.status = 'completed';
        execDoc.completedAt = new Date();
      } else {
        execDoc.status = 'running';
      }

      await execDoc.save();
      await syncWorkflowHistorySnapshot(execDoc);

      await ActivityModel.create({
        workspaceId: execDoc.workspaceId,
        userId,
        userName,
        actionType: 'workflow_approved',
        entityType: 'approval',
        entityId: approvalId,
        entityTitle: updatedApproval.workflowName,
        description: `Approved "${updatedApproval.stageName}" on workflow "${updatedApproval.workflowName}".`,
        metadata: { executionId: execDoc.executionId, createdReportId: updatedApproval.createdReportId },
      });

      if (hasRemainingSteps) {
        setImmediate(() => {
          void runWorkflowLoop(execDoc.executionId);
        });
      }
    } else {
      // Rejected: stop execution cleanly without executing downstream action or publishing report
      if (stepState) {
        stepState.status = 'failed';
        stepState.completedAt = new Date();
        stepState.error = `Rejected by ${userName}${comment ? `: ${comment}` : ''}`;
        stepState.outputSummary = stepState.error;
      }
      execDoc.status = 'cancelled';
      execDoc.error = `Human approval rejected by ${userName}${comment ? `: ${comment}` : ''}`;
      execDoc.completedAt = new Date();
      await execDoc.save();
      await syncWorkflowHistorySnapshot(execDoc);

      await ActivityModel.create({
        workspaceId: execDoc.workspaceId,
        userId,
        userName,
        actionType: 'workflow_rejected',
        entityType: 'approval',
        entityId: approvalId,
        entityTitle: updatedApproval.workflowName,
        description: `Rejected "${updatedApproval.stageName}" on workflow "${updatedApproval.workflowName}".`,
        metadata: { executionId: execDoc.executionId },
      });
    }
  }

  return {
    approval: updatedApproval,
    execution: execDoc,
    report: createdReport,
  };
}

export async function pauseWorkflowExecution(executionId: string, userId: string, userName: string) {
  const execDoc = await WorkflowExecutionModel.findOne({ executionId });
  if (!execDoc) throw new Error('Execution not found.');
  if (!['queued', 'running'].includes(execDoc.status)) {
    throw new Error(`Cannot pause execution in status "${execDoc.status}".`);
  }
  execDoc.pauseRequested = true;
  if (!activeWorkflowRuns.has(executionId)) {
    execDoc.status = 'paused';
    execDoc.pauseRequested = false;
  }
  await execDoc.save();
  await syncWorkflowHistorySnapshot(execDoc);

  await ActivityModel.create({
    workspaceId: execDoc.workspaceId,
    userId,
    userName,
    actionType: 'workflow_paused',
    entityType: 'workflow',
    entityId: execDoc.workflowId,
    entityTitle: execDoc.workflowName,
    description: `Paused workflow execution ${executionId}.`,
  });
  return execDoc;
}

export async function resumeWorkflowExecution(executionId: string, userId: string, userName: string) {
  const execDoc = await WorkflowExecutionModel.findOne({ executionId });
  if (!execDoc) throw new Error('Execution not found.');
  if (execDoc.status === 'cancelled' || execDoc.status === 'completed') {
    throw new Error(`Execution in status "${execDoc.status}" cannot be resumed.`);
  }
  if (execDoc.status === 'waiting_approval') {
    throw new Error('Execution is awaiting human approval in Approval Center.');
  }

  execDoc.pauseRequested = false;
  execDoc.cancelRequested = false;
  execDoc.error = null;
  for (const st of execDoc.stepStates) {
    if (st.status === 'running' || st.status === 'failed') {
      st.status = 'pending';
      st.error = null;
    }
  }
  execDoc.status = 'running';
  await execDoc.save();
  await syncWorkflowHistorySnapshot(execDoc);

  await ActivityModel.create({
    workspaceId: execDoc.workspaceId,
    userId,
    userName,
    actionType: 'workflow_resumed',
    entityType: 'workflow',
    entityId: execDoc.workflowId,
    entityTitle: execDoc.workflowName,
    description: `Resumed workflow execution ${executionId}.`,
  });

  setImmediate(() => {
    void runWorkflowLoop(executionId);
  });
  return execDoc;
}

export async function retryWorkflowExecution(executionId: string, userId: string, userName: string) {
  const execDoc = await WorkflowExecutionModel.findOne({ executionId });
  if (!execDoc) throw new Error('Execution not found.');
  if (!['failed', 'interrupted'].includes(execDoc.status)) {
    throw new Error(`Only failed or interrupted executions can be retried (current: ${execDoc.status}).`);
  }

  for (const st of execDoc.stepStates) {
    if (st.status === 'failed' || st.status === 'running') {
      st.status = 'pending';
      st.error = null;
    }
  }
  execDoc.status = 'running';
  execDoc.error = null;
  execDoc.completedAt = null;
  await execDoc.save();
  await syncWorkflowHistorySnapshot(execDoc);

  await ActivityModel.create({
    workspaceId: execDoc.workspaceId,
    userId,
    userName,
    actionType: 'workflow_retried',
    entityType: 'workflow',
    entityId: execDoc.workflowId,
    entityTitle: execDoc.workflowName,
    description: `Retried failed workflow execution ${executionId}.`,
  });

  setImmediate(() => {
    void runWorkflowLoop(executionId);
  });
  return execDoc;
}

export async function cancelWorkflowExecution(executionId: string, userId: string, userName: string) {
  const execDoc = await WorkflowExecutionModel.findOne({ executionId });
  if (!execDoc) throw new Error('Execution not found.');
  if (['completed', 'cancelled'].includes(execDoc.status)) {
    return execDoc;
  }

  execDoc.cancelRequested = true;
  execDoc.status = 'cancelled';
  execDoc.error = `Cancelled by ${userName}.`;
  execDoc.completedAt = new Date();
  for (const st of execDoc.stepStates) {
    if (['pending', 'running', 'waiting_approval'].includes(st.status)) {
      st.status = 'cancelled';
    }
  }
  await execDoc.save();
  await syncWorkflowHistorySnapshot(execDoc);

  await ApprovalRequestModel.updateMany(
    { executionId, status: 'pending' },
    {
      $set: {
        status: 'cancelled',
        decisionBy: userId,
        decisionByName: userName,
        decisionComment: 'Parent workflow execution cancelled.',
        decidedAt: new Date(),
      },
    }
  );

  return execDoc;
}

export async function recoverInterruptedWorkflowExecutions(): Promise<number> {
  try {
    const stale = await WorkflowExecutionModel.find({
      status: { $in: ['queued', 'running'] },
    });
    let count = 0;
    for (const execDoc of stale) {
      execDoc.status = 'interrupted';
      execDoc.error = 'Workflow execution interrupted by server restart. Safe to resume or retry.';
      for (const st of execDoc.stepStates) {
        if (st.status === 'running') {
          st.status = 'pending';
        }
      }
      await execDoc.save();
      await syncWorkflowHistorySnapshot(execDoc);
      count++;
    }
    return count;
  } catch (err: any) {
    console.warn('[WorkflowRecovery] Warning:', err.message);
    return 0;
  }
}
