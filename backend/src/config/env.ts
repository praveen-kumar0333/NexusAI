import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config();

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';

function resolveJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured) return configured;
  if (isProduction) {
    throw new Error('FATAL: JWT_SECRET environment variable is required in production.');
  }
  return crypto.randomBytes(32).toString('hex');
}

function resolveAiServiceSecret(): string {
  const configured = process.env.AI_SERVICE_SECRET?.trim();
  if (configured) return configured;
  if (isProduction) {
    throw new Error('FATAL: AI_SERVICE_SECRET environment variable is required in production.');
  }
  const ephemeral = crypto.randomBytes(32).toString('hex');
  process.env.AI_SERVICE_SECRET = ephemeral;
  return ephemeral;
}

export const config = {
  NODE_ENV,
  PORT: parseInt(process.env.PORT || '3000', 10),
  MONGODB_URI: process.env.MONGODB_URI || '',
  JWT_SECRET: resolveJwtSecret(),
  JWT_EXPIRES_IN: '7d',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:3000',
  APP_URL: process.env.APP_URL || '',
  ALLOWED_ORIGINS: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  AI_SERVICE_URL: process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001',
  AI_SERVICE_SECRET: resolveAiServiceSecret(),
};
