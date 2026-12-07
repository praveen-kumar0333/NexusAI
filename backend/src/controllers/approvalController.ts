import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.ts';
import { verifyWorkspaceAccess } from '../middleware/workspaceAccess.ts';
import { redactSensitive } from '../middleware/errorHandler.ts';
import { ApprovalRequestModel, IApprovalRequest } from '../models/ApprovalRequest.ts';
import { handleApprovalDecision } from '../services/workflowEngine.ts';

function formatApproval(a: IApprovalRequest) {
  return {
    id: a._id.toString(),
    approvalId: a.approvalId,
    workspaceId: a.workspaceId,
    workflowId: a.workflowId,
    workflowName: a.workflowName,
    executionId: a.executionId,
    stageId: a.stageId,
    stageName: a.stageName,
    requestedBy: a.requestedBy,
    requestedByName: a.requestedByName,
    actionType: a.actionType,
    proposedAction: a.proposedAction,
    evidence: a.evidence || {},
    status: a.status,
    decisionBy: a.decisionBy || null,
    decisionByName: a.decisionByName || null,
    decisionComment: a.decisionComment || null,
    decidedAt: a.decidedAt || null,
    createdReportId: a.createdReportId || null,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

export async function listApprovals(req: AuthenticatedRequest, res: Response) {
  try {
    const workspaceId = (req.query.workspaceId as string) || req.user?.activeWorkspaceId || '';
    const status = (req.query.status as string) || 'all';

    const access = await verifyWorkspaceAccess(workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const filter: Record<string, any> = { workspaceId };
    if (status && status !== 'all') {
      filter.status = status;
    }

    const approvals = await ApprovalRequestModel.find(filter).sort({ createdAt: -1 }).limit(100);
    return res.json({
      success: true,
      data: approvals.map(formatApproval),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getApproval(req: AuthenticatedRequest, res: Response) {
  try {
    const { approvalId } = req.params;
    const approval = await ApprovalRequestModel.findOne({ approvalId });
    if (!approval) {
      return res.status(404).json({ success: false, error: { message: 'Approval request not found.' } });
    }

    const access = await verifyWorkspaceAccess(approval.workspaceId, req.user?.id);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    return res.json({
      success: true,
      data: formatApproval(approval),
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function decideApproval(req: AuthenticatedRequest, res: Response) {
  try {
    const { approvalId } = req.params;
    const { decision, comment } = req.body;
    const userId = req.user?.id;
    const userName = req.user?.name || 'Authorized Reviewer';

    if (!userId) {
      return res.status(401).json({ success: false, error: { message: 'Authentication required.' } });
    }
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({
        success: false,
        error: { message: "decision must be 'approved' or 'rejected'." },
      });
    }

    const existing = await ApprovalRequestModel.findOne({ approvalId });
    if (!existing) {
      return res.status(404).json({ success: false, error: { message: 'Approval request not found.' } });
    }

    const access = await verifyWorkspaceAccess(existing.workspaceId, userId);
    if (!access.allowed) {
      return res.status(access.status).json({ success: false, error: { message: access.message } });
    }

    const result = await handleApprovalDecision({
      approvalId,
      decision,
      comment,
      userId,
      userName,
    });

    return res.json({
      success: true,
      data: {
        approval: formatApproval(result.approval),
        executionId: result.execution?.executionId || existing.executionId,
        executionStatus: result.execution?.status || null,
        createdReportId: result.approval.createdReportId || null,
      },
    });
  } catch (err: any) {
    if (err.message?.includes('APPROVAL_NOT_PENDING')) {
      return res.status(409).json({ success: false, error: { message: err.message } });
    }
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}
