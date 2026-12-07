import { Router } from 'express';
import { getDatabaseStatus } from '../config/db.ts';
import { aiServiceProxy } from '../services/aiServiceProxy.ts';
import { config } from '../config/env.ts';

const router = Router();

router.get('/', async (req, res) => {
  const dbStatus = getDatabaseStatus();
  const aiHealth = await aiServiceProxy.checkHealth();
  const isReadyEndpoint = req.baseUrl.endsWith('/ready');

  let aiReadyData: { geminiConfigured?: boolean; chromaReady?: boolean } = {};
  try {
    const readyRes = await fetch(`${config.AI_SERVICE_URL}/ready`).catch(() => null);
    if (readyRes && readyRes.ok) {
      const json: any = await readyRes.json().catch(() => null);
      if (json?.dependencies) {
        aiReadyData = {
          geminiConfigured: Boolean(json.dependencies.gemini_api_configured),
          chromaReady: Boolean(json.dependencies.vector_store_chromadb),
        };
      }
    }
  } catch {
    // Non-fatal readiness inspection
  }

  const ready = dbStatus.connected && aiHealth.available;
  const statusCode = isReadyEndpoint && !ready ? 503 : 200;

  return res.status(statusCode).json({
    status: ready ? 'healthy' : 'degraded',
    ready,
    timestamp: new Date().toISOString(),
    service: 'NexusAI Express Backend',
    version: '1.0.0',
    environment: process.env.NODE_ENV || 'development',
    integrations: {
      database: {
        configured: Boolean(process.env.MONGODB_URI) || dbStatus.isEmbedded,
        connected: dbStatus.connected,
        readyState: dbStatus.readyState,
        engine: 'MongoDB (Mongoose)',
        host: dbStatus.host,
        name: dbStatus.name,
        isEmbedded: dbStatus.isEmbedded,
      },
      aiService: {
        connected: aiHealth.available,
        status: aiHealth.available ? 'online' : 'offline',
        endpoint: config.AI_SERVICE_URL,
        ...aiReadyData,
      },
    },
  });
});

export default router;
