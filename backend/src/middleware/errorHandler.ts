import { Request, Response, NextFunction } from 'express';

export function redactSensitive(text: string): string {
  return String(text || '')
    .replace(/(AIza[0-9A-Za-z_-]{15,})/g, '[REDACTED_GOOGLE_KEY]')
    .replace(/(Bearer\s+[A-Za-z0-9\-_.]+)/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/((?:password|secret|token|api_key|apikey)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[REDACTED]');
}

export function errorHandler(
  err: any,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  const safeMsg = redactSensitive(err?.message || 'Internal server error occurred.');
  console.error('💥 [NexusAI Error]', safeMsg);

  const statusCode = err.statusCode || err.status || 500;
  const code = err.code || 'SERVER_ERROR';

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message: safeMsg,
      details: process.env.NODE_ENV === 'development' && err?.stack ? redactSensitive(err.stack) : undefined,
    },
  });
}
