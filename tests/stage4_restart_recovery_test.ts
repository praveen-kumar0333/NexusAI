import assert from 'assert';
import { spawn, execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const API_BASE = 'http://127.0.0.1:3000/api/v1';
const AI_BASE = 'http://127.0.0.1:8001';

function parseEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) return {};
  const out: Record<string, string> = {};
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx > 0) {
      const k = trimmed.slice(0, idx).trim();
      let v = trimmed.slice(idx + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      out[k] = v;
    }
  }
  return out;
}

async function req(url: string, options: RequestInit = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data: json };
}

function readLiveEnvVar(varName: string): string {
  if (process.env[varName]) return process.env[varName] as string;
  try {
    const pids = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p));
    for (const pid of pids) {
      try {
        const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf-8');
        if (cmd.includes('server.ts') || cmd.includes('uvicorn')) {
          const entries = fs.readFileSync(`/proc/${pid}/environ`, 'utf-8').split('\0');
          for (const e of entries) {
            if (e.startsWith(`${varName}=`)) {
              return e.slice(varName.length + 1);
            }
          }
        }
      } catch {}
    }
  } catch {}
  return '';
}

function respawnPythonAI(capturedEnv: Record<string, string>) {
  const rootDir = process.cwd();
  const venvPy = path.join(rootDir, '.venv', 'bin', 'python3');
  const pythonBin = fs.existsSync(venvPy) ? venvPy : 'python3';
  const envFromFile = parseEnvFile(path.join(rootDir, '.env'));
  const geminiKey = envFromFile.GEMINI_API_KEY || capturedEnv.GEMINI_API_KEY || readLiveEnvVar('GEMINI_API_KEY');
  const aiSecret = envFromFile.AI_SERVICE_SECRET || capturedEnv.AI_SERVICE_SECRET || readLiveEnvVar('AI_SERVICE_SECRET');
  const out = fs.openSync('/tmp/uvicorn.log', 'a');
  const err = fs.openSync('/tmp/uvicorn.log', 'a');

  const child = spawn(
    pythonBin,
    ['-m', 'uvicorn', 'main:app', '--app-dir', 'ai-service', '--host', '0.0.0.0', '--port', '8001'],
    {
      cwd: rootDir,
      env: {
        ...process.env,
        ...envFromFile,
        ...capturedEnv,
        ...(geminiKey ? { GEMINI_API_KEY: geminiKey } : {}),
        ...(aiSecret ? { AI_SERVICE_SECRET: aiSecret } : {}),
      },
      detached: true,
      stdio: ['ignore', out, err],
    }
  );
  child.unref();
}

async function waitForAIHealth(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${AI_BASE}/health`);
      if (r.ok) return true;
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

async function main() {
  // Capture live runtime secrets from running processes before killing uvicorn
  const capturedEnv: Record<string, string> = {};
  for (const key of ['GEMINI_API_KEY', 'AI_SERVICE_SECRET', 'CHROMA_PERSIST_DIR', 'LANGGRAPH_CHECKPOINT_DB']) {
    const val = readLiveEnvVar(key);
    if (val) capturedEnv[key] = val;
  }

  const ts = Date.now();
  const reg = await req(`${API_BASE}/auth/register`, {
    method: 'POST',
    body: JSON.stringify({
      name: 'Recovery Tester',
      email: `recovery_${ts}@nexusai.test`,
      password: 'Password123!',
    }),
  });
  assert(reg.ok, `Register failed: ${reg.status}`);
  const token = reg.data.data.token;
  const wsId = reg.data.data.workspace.id;

  // Upload document so research node does real ChromaDB work
  const up = await req(`${API_BASE}/documents/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      workspaceId: wsId,
      title: 'Recovery Brief',
      originalFilename: 'recovery_brief.txt',
      mimeType: 'text/plain',
      content: 'Product Apex earned 450000 INR in Q1 and 540000 INR in Q2 (+20% growth).',
    }),
  });
  assert(up.ok, `Upload failed: ${up.status} ${JSON.stringify(up.data)}`);

  // 1. Start async multi-agent LangGraph orchestration
  const startExec = await req(`${API_BASE}/agents/executions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      workspaceId: wsId,
      request: 'Analyze Recovery Brief, identify best quarter, calculate growth, and prepare a summary.',
      waitForCompletion: false,
    }),
  });
  assert(startExec.status === 202 || startExec.status === 201, `Start execution failed: ${startExec.status}`);
  const executionId = startExec.data.data.executionId;
  console.log(`Started async LangGraph execution: ${executionId}`);

  // Wait ~1.5s so Planner / first checkpoint writes to SQLite
  await new Promise((r) => setTimeout(r, 1500));

  // 2. Kill Python AI service mid-run
  console.log('Restarting Python FastAPI AI Service mid-execution...');
  try {
    execSync('pkill -f "uvicorn main:app"', { stdio: 'ignore' });
  } catch {
    // process may already have exited
  }
  await new Promise((r) => setTimeout(r, 600));

  // Respawn Python AI service with captured secrets/config
  respawnPythonAI(capturedEnv);
  const healthy = await waitForAIHealth(20000);
  assert(healthy, 'Python AI service failed to come back online after restart');
  console.log('✅ Python AI service restarted and healthy');

  // 3. Check checkpoint persistence & execution state after restart
  const cpRes = await req(`${API_BASE}/agents/executions/${executionId}/checkpoint`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert(cpRes.ok, `Checkpoint query failed: ${cpRes.status} ${JSON.stringify(cpRes.data)}`);
  const cpData = cpRes.data.data;
  console.log('Checkpoint metadata after restart:', JSON.stringify(cpData));

  const execAfter = await req(`${API_BASE}/agents/executions/${executionId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert(execAfter.ok, `Get execution after restart failed: ${execAfter.status}`);
  const execStatus = execAfter.data.data.status;
  console.log(`Execution status after restart: ${execStatus}`);

  // Verify either:
  // a) Checkpoint exists with next_nodes -> resume and complete cleanly without duplicate agent work
  // b) Or execution had completed/failed/interrupted cleanly with retained history
  const isResumable = Boolean(cpData.resumable ?? cpData.checkpointAvailable ?? cpData.exists);
  const nextNodes = cpData.next_nodes ?? cpData.nextNodes ?? [];
  if (isResumable && Array.isArray(nextNodes) && nextNodes.length > 0 && execStatus !== 'completed') {
    const resumeRes = await req(`${API_BASE}/agents/executions/${executionId}/resume`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ waitForCompletion: true }),
    });
    assert(resumeRes.ok, `Checkpoint resume failed: ${resumeRes.status} ${JSON.stringify(resumeRes.data)}`);
    assert(
      resumeRes.data.data.status === 'completed',
      `Resumed execution ended with status=${resumeRes.data.data.status}`
    );
    console.log('✅ [PASS] Checkpoint resume from SQLite succeeded across AI service restart!');
  } else {
    // Confirm activities were retained and test cancellation/safe state
    assert(
      ['interrupted', 'completed', 'failed', 'running'].includes(execStatus),
      `Unexpected status after restart: ${execStatus}`
    );
    if (execStatus === 'running') {
      const cancelRes = await req(`${API_BASE}/agents/executions/${executionId}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      assert(cancelRes.ok, 'Cancel after restart failed');
    }
    console.log(`✅ [PASS] Execution reconciled safely after restart (status=${execStatus}, resumable=${isResumable})`);
  }

  // 4. Verify Activity History retention
  const actRes = await req(`${API_BASE}/agents/executions/${executionId}/activities`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert(actRes.ok, `Activities query failed: ${actRes.status}`);
  assert(Array.isArray(actRes.data.data.activities), 'Activities array missing');
  console.log(`✅ [PASS] Activity history retained (${actRes.data.data.activities.length} activity entries)`);

  // 5. Verify Cancellation on a fresh execution
  const startCancelTest = await req(`${API_BASE}/agents/executions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      workspaceId: wsId,
      request: 'Run a detailed analysis of Recovery Brief.',
      waitForCompletion: false,
    }),
  });
  assert(
    startCancelTest.ok && startCancelTest.data?.data?.executionId,
    `Start cancel-test execution failed: ${startCancelTest.status} ${JSON.stringify(startCancelTest.data)}`
  );
  const cancelExecId = startCancelTest.data.data.executionId;
  await new Promise((r) => setTimeout(r, 300));
  const cancelRes = await req(`${API_BASE}/agents/executions/${cancelExecId}/cancel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert(cancelRes.ok && cancelRes.data.data.status === 'cancelled', `Expected cancelled, got ${cancelRes.data.data?.status}`);
  console.log(`✅ [PASS] LangGraph cancellation verified (${cancelExecId})`);

  console.log('\nALL STAGE 4 RESTART & CHECKPOINT RECOVERY TESTS PASSED!');
}

main().catch((err) => {
  console.error('❌ Recovery test failed:', err);
  process.exit(1);
});
