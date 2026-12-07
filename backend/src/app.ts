import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config/env.ts';
import { errorHandler } from './middleware/errorHandler.ts';

// Route imports
import healthRoutes from './routes/healthRoutes.ts';
import authRoutes from './routes/authRoutes.ts';
import userRoutes from './routes/userRoutes.ts';
import workspaceRoutes from './routes/workspaceRoutes.ts';
import conversationRoutes from './routes/conversationRoutes.ts';
import documentRoutes from './routes/documentRoutes.ts';
import agentRoutes from './routes/agentRoutes.ts';
import workflowRoutes from './routes/workflowRoutes.ts';
import approvalRoutes from './routes/approvalRoutes.ts';
import reportRoutes from './routes/reportRoutes.ts';

function normalizeOrigin(raw: string): string {
  try {
    return new URL(raw).origin.toLowerCase();
  } catch {
    return '';
  }
}

function getConfiguredOrigins(): Set<string> {
  const allowed = new Set<string>();
  const candidates = [config.CLIENT_URL, config.APP_URL, ...config.ALLOWED_ORIGINS];
  for (const item of candidates) {
    if (!item || item === 'MY_APP_URL') continue;
    const norm = normalizeOrigin(item);
    if (norm) allowed.add(norm);
  }
  return allowed;
}

export function isRequestOriginAllowed(origin: string | undefined, req: Request): boolean {
  if (!origin) return true;
  const normOrigin = normalizeOrigin(origin);
  if (!normOrigin) return false;

  const configured = getConfiguredOrigins();
  if (configured.has(normOrigin)) return true;

  // Same-host check (supports Cloud Run / reverse-proxied preview hostnames)
  const forwardedHost = (req.headers['x-forwarded-host'] as string)?.split(',')[0]?.trim();
  const requestHost = (forwardedHost || req.headers.host || '').toLowerCase();
  try {
    const parsed = new URL(normOrigin);
    if (requestHost && parsed.host.toLowerCase() === requestHost) {
      return true;
    }
    // Allow loopback origins in non-production
    if (
      config.NODE_ENV !== 'production' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

function csrfProtection(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    return next();
  }

  // Only enforce CSRF origin verification on cookie-authenticated mutations without Bearer header
  const authHeader = req.headers['authorization'];
  const hasBearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ');
  const hasSessionCookie = Boolean((req as any).cookies?.token);

  if (!hasBearer && hasSessionCookie) {
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (secFetchSite === 'cross-site') {
      return res.status(403).json({
        success: false,
        error: { code: 'CSRF_BLOCKED', message: 'Cross-site cookie mutation blocked.' },
      });
    }

    const originHeader = req.headers.origin as string | undefined;
    const refererHeader = req.headers.referer as string | undefined;
    const sourceOrigin = originHeader || (refererHeader ? normalizeOrigin(refererHeader) : undefined);
    if (sourceOrigin && !isRequestOriginAllowed(sourceOrigin, req)) {
      return res.status(403).json({
        success: false,
        error: { code: 'CSRF_ORIGIN_MISMATCH', message: 'Request origin is not authorized for cookie authentication.' },
      });
    }
  }

  return next();
}

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  // Origin-validated CORS with credentials support
  app.use(
    cors((req: Request, callback) => {
      const origin = req.headers.origin as string | undefined;
      if (isRequestOriginAllowed(origin, req)) {
        callback(null, {
          origin: origin || false,
          credentials: true,
          methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
          allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
        });
      } else {
        callback(null, { origin: false });
      }
    })
  );

  // Cookie Parser
  app.use(cookieParser());

  // Body Parsers
  app.use(express.json({ limit: '20mb' }));
  app.use(express.urlencoded({ extended: true, limit: '20mb' }));

  // CSRF Origin Guard for cookie-based mutations
  app.use('/api/v1', csrfProtection);

  // API v1 Routing
  const apiV1 = express.Router();
  apiV1.use('/health', healthRoutes);
  apiV1.use('/ready', healthRoutes);
  apiV1.use('/auth', authRoutes);
  apiV1.use('/users', userRoutes);
  apiV1.use('/workspaces', workspaceRoutes);
  apiV1.use('/conversations', conversationRoutes);
  apiV1.use('/documents', documentRoutes);
  apiV1.use('/agents', agentRoutes);
  apiV1.use('/workflows', workflowRoutes);
  apiV1.use('/approvals', approvalRoutes);
  apiV1.use('/reports', reportRoutes);

  app.use('/api/v1', apiV1);

  // Centralized Error Handler
  app.use(errorHandler);

  return app;
}
