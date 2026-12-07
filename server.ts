import path from 'path';
import { spawn, execSync } from 'child_process';
import express from 'express';
import { createApp } from './backend/src/app.ts';
import { config } from './backend/src/config/env.ts';
import { connectDatabase } from './backend/src/config/db.ts';
import { recoverInterruptedAgentExecutions } from './backend/src/controllers/agentController.ts';
import { recoverInterruptedWorkflowExecutions } from './backend/src/services/workflowEngine.ts';
import { workflowScheduler } from './backend/src/services/workflowScheduler.ts';

import fs from 'fs';

async function ensureAIService() {
  try {
    const res = await fetch('http://127.0.0.1:8001/health').catch(() => null);
    let needsSpawn = !res || !res.ok;

    // Verify any existing AI service matches the current inter-service secret
    if (!needsSpawn) {
      const authCheck = await fetch('http://127.0.0.1:8001/api/v1/agents/list', {
        headers: { 'X-AI-Service-Secret': config.AI_SERVICE_SECRET },
      }).catch(() => null);
      if (!authCheck || !authCheck.ok) {
        console.log('🔄 [NexusAI Platform] Restarting FastAPI AI service to sync runtime configuration...');
        try {
          execSync('pkill -f "uvicorn main:app"', { stdio: 'ignore' });
          await new Promise((r) => setTimeout(r, 600));
        } catch {
          // ignore
        }
        needsSpawn = true;
      }
    }

    if (needsSpawn) {
      console.log('🔄 [NexusAI Platform] Spawning FastAPI AI service on port 8001...');
      const out = fs.openSync('/tmp/uvicorn.log', 'a');
      const err = fs.openSync('/tmp/uvicorn.log', 'a');
      const venvPython = path.resolve(process.cwd(), '.venv/bin/python3');
      const pythonBin = fs.existsSync(venvPython) ? venvPython : 'python3';
      const child = spawn(
        pythonBin,
        ['-m', 'uvicorn', 'main:app', '--app-dir', 'ai-service', '--host', '0.0.0.0', '--port', '8001'],
        {
          detached: true,
          stdio: ['ignore', out, err],
          env: process.env,
        }
      );
      child.unref();

      // Poll up to 8 seconds for uvicorn + chromadb startup
      for (let i = 0; i < 16; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const check = await fetch('http://127.0.0.1:8001/health').catch(() => null);
        if (check && check.ok) {
          console.log('⚡ [NexusAI Platform] FastAPI AI service online on port 8001.');
          return;
        }
      }
      console.warn('⚠️ [NexusAI Platform] FastAPI AI service did not respond within timeout; check /tmp/uvicorn.log.');
    } else {
      console.log('✅ [NexusAI Platform] FastAPI AI service is active on port 8001.');
    }
  } catch (err: any) {
    console.warn('⚠️ [NexusAI Platform] Could not auto-spawn Python AI service:', err.message);
  }
}

async function startServer() {
  const PORT = parseInt(process.env.PORT || '3000', 10);
  const isProduction = process.env.NODE_ENV === 'production';

  console.log('🔄 [NexusAI Platform] Initializing unified server on port', PORT);

  // 1. Initialize MongoDB connection (real MongoDB engine)
  await connectDatabase();

  // 2. Ensure Python AI service is available
  await ensureAIService();

  // 2b. Recover any interrupted agent or workflow runs safely & start persistent scheduler
  const recoveredAgents = await recoverInterruptedAgentExecutions();
  const recoveredWorkflows = await recoverInterruptedWorkflowExecutions();
  if (recoveredAgents > 0 || recoveredWorkflows > 0) {
    console.log(
      `🔄 [NexusAI Recovery] Reconciled ${recoveredAgents} agent run(s) and ${recoveredWorkflows} workflow run(s) safely as interrupted.`
    );
  }
  workflowScheduler.start();

  // 3. Create Express application with all /api/v1 routes mounted
  const app = createApp();

  if (!isProduction) {
    // Development mode: Mount Vite middleware
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    console.log('⚡ [NexusAI Platform] Vite middleware attached in dev mode.');
  } else {
    // Production mode: Serve built static bundle from dist/
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.use('/api', (_req, res) => {
      res.status(404).json({ success: false, error: { message: 'API endpoint not found.' } });
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
    console.log('📦 [NexusAI Platform] Serving production static build.');
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 [NexusAI Platform] Live at http://0.0.0.0:${PORT}`);
    console.log(`   API Endpoint: http://0.0.0.0:${PORT}/api/v1/health`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
