import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.ts';
import { UserModel } from '../models/User.ts';
import { WorkspaceModel } from '../models/Workspace.ts';
import { ActivityModel } from '../models/Activity.ts';
import { AuthenticatedRequest } from '../middleware/auth.ts';
import { redactSensitive } from '../middleware/errorHandler.ts';

function getSessionCookieOptions(req: Request, includeMaxAge = true): Record<string, any> {
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol;
  const isHttps = req.secure || proto === 'https';
  const base: Record<string, any> = {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
  };
  if (isHttps) {
    base.partitioned = true;
  }
  if (includeMaxAge) {
    base.maxAge = 7 * 24 * 60 * 60 * 1000;
  }
  return base;
}

export async function register(req: Request, res: Response) {
  try {
    const { name, email, password } = req.body;

    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string' || !name.trim() || !email.trim() || !password) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_INPUT', message: 'Name, email, and password are required.' },
      });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        error: { code: 'WEAK_PASSWORD', message: 'Password must be at least 6 characters long.' },
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // 1. Check duplicate email in MongoDB
    const existing = await UserModel.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({
        success: false,
        error: { code: 'EMAIL_IN_USE', message: 'An account with this email already exists.' },
      });
    }

    // 2. Hash password with bcrypt
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // 3. Create User in MongoDB
    const user = await UserModel.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'member',
      activeWorkspaceId: '',
    });

    const userId = user._id.toString();

    // 4. Automatically provision default workspace in MongoDB
    const workspace = await WorkspaceModel.create({
      name: `${name.trim()}'s Workspace`,
      slug: `${name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-ws-${Date.now().toString().slice(-4)}`,
      ownerId: userId,
      members: [
        {
          userId,
          role: 'owner',
          joinedAt: new Date(),
        },
      ],
      settings: {
        allowAgentAutonomousActions: false,
        requireApprovalForTools: true,
        defaultModel: 'gemini-2.5-flash',
        maxContextTokens: 8192,
      },
    });

    const workspaceId = workspace._id.toString();
    user.activeWorkspaceId = workspaceId;
    await user.save();

    // 5. Log audit activity in MongoDB
    await ActivityModel.create({
      workspaceId,
      userId,
      userName: user.name,
      actionType: 'workspace_updated',
      entityType: 'workspace',
      entityId: workspaceId,
      entityTitle: workspace.name,
      description: `Default workspace created for ${user.name}`,
    });

    // 6. Generate JWT token
    const token = jwt.sign(
      { id: userId, email: user.email, role: user.role },
      config.JWT_SECRET as jwt.Secret,
      { expiresIn: '7d' }
    );

    // 7. Set secure HttpOnly cookie
    res.cookie('token', token, getSessionCookieOptions(req, true));

    return res.status(201).json({
      success: true,
      data: {
        token,
        user: {
          id: userId,
          name: user.name,
          email: user.email,
          role: user.role,
          activeWorkspaceId: workspaceId,
        },
        workspace: {
          id: workspaceId,
          name: workspace.name,
          slug: workspace.slug,
          ownerId: workspace.ownerId,
          settings: workspace.settings,
          createdAt: workspace.createdAt,
        },
      },
    });
  } catch (err: any) {
    console.error('Registration error:', redactSensitive(err?.message || 'Unknown error'));
    return res.status(500).json({
      success: false,
      error: { code: 'REGISTRATION_ERROR', message: redactSensitive(err?.message || 'Registration error') },
    });
  }
}

export async function login(req: Request, res: Response) {
  try {
    const { email, password } = req.body;

    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({
        success: false,
        error: { code: 'MISSING_CREDENTIALS', message: 'Email and password are required.' },
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    // 1. Query MongoDB for User
    const user = await UserModel.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
      });
    }

    // 2. Verify password
    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
      });
    }

    const userId = user._id.toString();

    // 3. Find active workspace or fallback to owned workspace in MongoDB
    let workspace = null;
    if (user.activeWorkspaceId) {
      workspace = await WorkspaceModel.findById(user.activeWorkspaceId);
    }
    if (!workspace) {
      workspace = await WorkspaceModel.findOne({
        $or: [{ ownerId: userId }, { 'members.userId': userId }],
      });
    }
    if (!workspace) {
      // Auto-provision if user somehow has no workspace
      workspace = await WorkspaceModel.create({
        name: `${user.name}'s Workspace`,
        slug: `${user.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-ws-${Date.now().toString().slice(-4)}`,
        ownerId: userId,
        members: [{ userId, role: 'owner', joinedAt: new Date() }],
        settings: {
          allowAgentAutonomousActions: false,
          requireApprovalForTools: true,
          defaultModel: 'gemini-2.5-flash',
          maxContextTokens: 8192,
        },
      });
      user.activeWorkspaceId = workspace._id.toString();
      await user.save();
    }

    const workspaceId = workspace._id.toString();

    // 4. Generate JWT token
    const token = jwt.sign(
      { id: userId, email: user.email, role: user.role },
      config.JWT_SECRET as jwt.Secret,
      { expiresIn: '7d' }
    );

    // 5. Set secure HttpOnly cookie
    res.cookie('token', token, getSessionCookieOptions(req, true));

    return res.json({
      success: true,
      data: {
        token,
        user: {
          id: userId,
          name: user.name,
          email: user.email,
          role: user.role,
          activeWorkspaceId: workspaceId,
        },
        workspace: {
          id: workspaceId,
          name: workspace.name,
          slug: workspace.slug,
          ownerId: workspace.ownerId,
          settings: workspace.settings,
          createdAt: workspace.createdAt,
        },
      },
    });
  } catch (err: any) {
    console.error('Login error:', redactSensitive(err?.message || 'Unknown error'));
    return res.status(500).json({
      success: false,
      error: { code: 'LOGIN_ERROR', message: redactSensitive(err?.message || 'Login error') },
    });
  }
}

export async function getCurrentUser(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ success: false, error: { message: 'Unauthorized session.' } });
    }

    const user = await UserModel.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'User not found.' },
      });
    }

    let workspace = null;
    if (user.activeWorkspaceId) {
      workspace = await WorkspaceModel.findById(user.activeWorkspaceId);
    }
    if (!workspace) {
      workspace = await WorkspaceModel.findOne({
        $or: [{ ownerId: userId }, { 'members.userId': userId }],
      });
    }

    const wsId = workspace ? workspace._id.toString() : '';

    return res.json({
      success: true,
      data: {
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          activeWorkspaceId: wsId,
        },
        workspace: workspace
          ? {
              id: wsId,
              name: workspace.name,
              slug: workspace.slug,
              ownerId: workspace.ownerId,
              settings: workspace.settings,
              createdAt: workspace.createdAt,
            }
          : null,
      },
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: redactSensitive(err.message) },
    });
  }
}

export async function logout(req: Request, res: Response) {
  res.clearCookie('token', getSessionCookieOptions(req, false));
  return res.json({
    success: true,
    message: 'Logged out successfully.',
  });
}
