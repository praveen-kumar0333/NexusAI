import mongoose from 'mongoose';
import { WorkspaceModel } from '../models/Workspace.ts';

export async function verifyWorkspaceAccess(
  workspaceId: string,
  userId?: string
): Promise<{ allowed: boolean; status: number; message?: string }> {
  if (!userId) {
    return { allowed: false, status: 401, message: 'Unauthorized.' };
  }
  if (!workspaceId || !mongoose.Types.ObjectId.isValid(workspaceId)) {
    return { allowed: false, status: 400, message: 'Invalid workspaceId.' };
  }

  const workspace = await WorkspaceModel.findById(workspaceId);
  if (!workspace) {
    return { allowed: false, status: 404, message: 'Workspace not found.' };
  }

  const isOwner = workspace.ownerId === userId;
  const isMember = Array.isArray(workspace.members)
    ? workspace.members.some((m: any) => m.userId === userId)
    : false;

  if (!isOwner && !isMember) {
    return {
      allowed: false,
      status: 403,
      message: 'Access denied: you do not have permission to access this workspace.',
    };
  }

  return { allowed: true, status: 200 };
}
