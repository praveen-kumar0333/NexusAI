import mongoose from 'mongoose';
import { Response } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.ts';
import { verifyWorkspaceAccess } from '../middleware/workspaceAccess.ts';
import { redactSensitive } from '../middleware/errorHandler.ts';
import { UserModel } from '../models/User.ts';

export async function getProfile(req: AuthenticatedRequest, res: Response) {
  try {
    const user = await UserModel.findById(req.user?.id);
    if (!user) {
      return res.status(404).json({ success: false, error: { message: 'User not found in MongoDB.' } });
    }

    return res.json({
      success: true,
      data: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        activeWorkspaceId: user.activeWorkspaceId,
        createdAt: user.createdAt,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}

export async function updateProfile(req: AuthenticatedRequest, res: Response) {
  try {
    const user = await UserModel.findById(req.user?.id);
    if (!user) {
      return res.status(404).json({ success: false, error: { message: 'User not found in MongoDB.' } });
    }

    const { name, activeWorkspaceId } = req.body;
    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ success: false, error: { message: 'Name must be a non-empty string.' } });
      }
      user.name = name.trim().slice(0, 120);
    }

    if (activeWorkspaceId !== undefined && activeWorkspaceId !== '') {
      if (typeof activeWorkspaceId !== 'string' || !mongoose.Types.ObjectId.isValid(activeWorkspaceId)) {
        return res.status(400).json({ success: false, error: { message: 'Invalid activeWorkspaceId format.' } });
      }
      const access = await verifyWorkspaceAccess(activeWorkspaceId, user._id.toString());
      if (!access.allowed) {
        return res.status(access.status).json({ success: false, error: { message: access.message } });
      }
      user.activeWorkspaceId = activeWorkspaceId;
    }

    await user.save();

    return res.json({
      success: true,
      data: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        activeWorkspaceId: user.activeWorkspaceId,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: { message: redactSensitive(err.message) } });
  }
}
