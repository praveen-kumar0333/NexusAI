import mongoose from 'mongoose';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.ts';
import { redactSensitive } from '../middleware/errorHandler.ts';
import { WorkspaceModel } from '../models/Workspace.ts';
import { UserModel } from '../models/User.ts';
import { ConversationModel } from '../models/Conversation.ts';
import { DocumentModel } from '../models/Document.ts';
import { AgentModel } from '../models/Agent.ts';
import { WorkflowModel } from '../models/Workflow.ts';
import { ActivityModel } from '../models/Activity.ts';

export async function listWorkspaces(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, error: { message: 'Unauthorized.' } });
    }

    // Workspaces user owns or is a member of
    const workspaces = await WorkspaceModel.find({
      $or: [{ ownerId: userId }, { 'members.userId': userId }],
    }).sort({ createdAt: -1 });

    const formatted = workspaces.map((w) => ({
      id: w._id.toString(),
      name: w.name,
      slug: w.slug,
      ownerId: w.ownerId,
      settings: w.settings,
      members: w.members,
      createdAt: w.createdAt,
    }));

    return res.json({
      success: true,
      data: formatted,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function getWorkspace(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({ success: false, error: { message: 'Unauthorized.' } });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Workspace not found in MongoDB.' },
      });
    }

    const workspace = await WorkspaceModel.findById(id);
    if (!workspace) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Workspace not found in MongoDB.' },
      });
    }

    // Ownership / membership check
    const isOwner = workspace.ownerId === userId;
    const isMember = workspace.members.some((m: any) => m.userId === userId);
    if (!isOwner && !isMember) {
      return res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Access denied to this workspace.' },
      });
    }

    const wsId = workspace._id.toString();

    // Compute actual real counts from MongoDB
    const [totalConversations, totalDocuments, activeAgents, completedWorkflows, recentActivities] =
      await Promise.all([
        ConversationModel.countDocuments({ workspaceId: wsId }),
        DocumentModel.countDocuments({ workspaceId: wsId }),
        AgentModel.countDocuments({ status: { $ne: 'offline' } }),
        WorkflowModel.countDocuments({ workspaceId: wsId, status: 'completed' }),
        ActivityModel.find({ workspaceId: wsId }).sort({ createdAt: -1 }).limit(10),
      ]);

    return res.json({
      success: true,
      data: {
        id: wsId,
        name: workspace.name,
        slug: workspace.slug,
        ownerId: workspace.ownerId,
        settings: workspace.settings,
        members: workspace.members,
        createdAt: workspace.createdAt,
        stats: {
          totalConversations,
          totalDocuments,
          activeAgents,
          completedWorkflows,
        },
        recentActivities: recentActivities.map((a) => ({
          id: a._id.toString(),
          workspaceId: a.workspaceId,
          userId: a.userId,
          userName: a.userName,
          actionType: a.actionType,
          entityType: a.entityType,
          entityId: a.entityId,
          entityTitle: a.entityTitle,
          description: a.description,
          createdAt: a.createdAt,
        })),
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function createWorkspace(req: AuthenticatedRequest, res: Response) {
  try {
    const { name, settings } = req.body;
    const userId = req.user?.id;
    const userName = req.user?.name || 'User';

    if (!userId) {
      return res.status(401).json({ success: false, error: { message: 'Unauthorized.' } });
    }

    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_INPUT', message: 'Workspace name is required.' },
      });
    }

    const slug = `${name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${Date.now().toString().slice(-4)}`;

    const newWorkspace = await WorkspaceModel.create({
      name: name.trim(),
      slug,
      ownerId: userId,
      members: [
        {
          userId,
          role: 'owner',
          joinedAt: new Date(),
        },
      ],
      settings: {
        allowAgentAutonomousActions: settings?.allowAgentAutonomousActions ?? false,
        requireApprovalForTools: settings?.requireApprovalForTools ?? true,
        defaultModel: settings?.defaultModel ?? 'gemini-2.5-flash',
        maxContextTokens: settings?.maxContextTokens ?? 8192,
      },
    });

    const wsId = newWorkspace._id.toString();

    // Update user's active workspace
    await UserModel.findByIdAndUpdate(userId, { activeWorkspaceId: wsId });

    // Log in MongoDB activity ledger
    await ActivityModel.create({
      workspaceId: wsId,
      userId,
      userName,
      actionType: 'workspace_updated',
      entityType: 'workspace',
      entityId: wsId,
      entityTitle: newWorkspace.name,
      description: `Created workspace "${newWorkspace.name}"`,
    });

    return res.status(201).json({
      success: true,
      data: {
        id: wsId,
        name: newWorkspace.name,
        slug: newWorkspace.slug,
        ownerId: newWorkspace.ownerId,
        settings: newWorkspace.settings,
        createdAt: newWorkspace.createdAt,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function updateWorkspace(req: AuthenticatedRequest, res: Response) {
  try {
    const { id } = req.params;
    const userId = req.user?.id;

    if (!userId) {
      return res.status(401).json({ success: false, error: { message: 'Unauthorized.' } });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Workspace not found in MongoDB.' },
      });
    }

    const workspace = await WorkspaceModel.findById(id);
    if (!workspace) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Workspace not found in MongoDB.' },
      });
    }

    // Ownership check for editing
    const isOwner = workspace.ownerId === userId;
    const isAdmin = workspace.members.some((m: any) => m.userId === userId && ['owner', 'admin'].includes(m.role));
    if (!isOwner && !isAdmin) {
      return res.status(403).json({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Only workspace owners or admins can modify settings.' },
      });
    }

    const { name, settings } = req.body;
    if (typeof name === 'string' && name.trim()) {
      workspace.name = name.trim().slice(0, 120);
    }
    if (settings && typeof settings === 'object') {
      const nextSettings = { ...workspace.settings };
      if (typeof settings.allowAgentAutonomousActions === 'boolean') {
        nextSettings.allowAgentAutonomousActions = settings.allowAgentAutonomousActions;
      }
      if (typeof settings.requireApprovalForTools === 'boolean') {
        nextSettings.requireApprovalForTools = settings.requireApprovalForTools;
      }
      if (
        typeof settings.defaultModel === 'string' &&
        ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-3.1-flash-lite'].includes(settings.defaultModel)
      ) {
        nextSettings.defaultModel = settings.defaultModel;
      }
      if (
        typeof settings.maxContextTokens === 'number' &&
        Number.isFinite(settings.maxContextTokens) &&
        settings.maxContextTokens >= 512 &&
        settings.maxContextTokens <= 128000
      ) {
        nextSettings.maxContextTokens = Math.floor(settings.maxContextTokens);
      }
      workspace.settings = nextSettings;
    }

    await workspace.save();

    await ActivityModel.create({
      workspaceId: workspace._id.toString(),
      userId,
      userName: req.user?.name || 'User',
      actionType: 'workspace_updated',
      entityType: 'workspace',
      entityId: workspace._id.toString(),
      entityTitle: workspace.name,
      description: 'Updated workspace governance policies and settings',
    });

    return res.json({
      success: true,
      data: {
        id: workspace._id.toString(),
        name: workspace.name,
        slug: workspace.slug,
        ownerId: workspace.ownerId,
        settings: workspace.settings,
        createdAt: workspace.createdAt,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}
