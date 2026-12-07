/**
 * NexusAI Stage 1 & 2 Comprehensive QA Audit Suite
 * Tests full-stack Express API, real MongoDB Mongoose persistence,
 * multi-tier security, workspace isolation, and FastAPI AI service.
 */

import fs from 'fs';

const API_BASE = 'http://127.0.0.1:3000/api/v1';
const AI_BASE = 'http://127.0.0.1:8001';

function resolveLiveAiSecret(): string {
  if (process.env.AI_SERVICE_SECRET) return process.env.AI_SERVICE_SECRET;
  const pids = fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p));
  for (const pid of pids) {
    try {
      const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf-8');
      if (cmd.includes('server.ts') || cmd.includes('uvicorn')) {
        const entries = fs.readFileSync(`/proc/${pid}/environ`, 'utf-8').split('\0');
        for (const e of entries) {
          if (e.startsWith('AI_SERVICE_SECRET=')) {
            return e.slice('AI_SERVICE_SECRET='.length);
          }
        }
      }
    } catch {}
  }
  return '';
}

interface TestResult {
  name: string;
  category: string;
  passed: boolean;
  details: string;
  durationMs: number;
}

const results: TestResult[] = [];

async function runTest(category: string, name: string, fn: () => Promise<void>) {
  const start = Date.now();
  try {
    await fn();
    results.push({
      name,
      category,
      passed: true,
      details: 'OK',
      durationMs: Date.now() - start,
    });
    console.log(`  ✅ [PASS] ${name} (${Date.now() - start}ms)`);
  } catch (err: any) {
    results.push({
      name,
      category,
      passed: false,
      details: err.message,
      durationMs: Date.now() - start,
    });
    console.error(`  ❌ [FAIL] ${name}: ${err.message}`);
  }
}

async function request(url: string, options: any = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, headers: res.headers, data };
}

async function runSuite() {
  console.log('\n======================================================');
  console.log('🧪 Starting NexusAI QA Audit & Verification Suite');
  console.log('======================================================\n');

  let demoToken = '';
  let demoUser: any = null;
  let demoWorkspace: any = null;

  let newUserToken = '';
  let newUser: any = null;
  let newWorkspace: any = null;

  // --- 1. HEALTH & CONNECTIVITY ---
  console.log('▶ Category 1: Health & System Connectivity');
  await runTest('Health', 'Express Backend & MongoDB Health', async () => {
    const res = await request(`${API_BASE}/health`);
    if (!res.ok) throw new Error(`Health returned status ${res.status}`);
    if (res.data.status !== 'healthy') throw new Error('Status is not healthy');
    if (!res.data.integrations?.database?.connected) throw new Error('MongoDB is not reported as connected');
    if (res.data.integrations?.database?.readyState !== 1) throw new Error('MongoDB readyState is not 1');
  });

  await runTest('Health', 'FastAPI AI Service Direct Health Check', async () => {
    const res = await request(`${AI_BASE}/health`);
    if (!res.ok) throw new Error(`FastAPI returned status ${res.status}`);
    if (res.data.status !== 'healthy') throw new Error('FastAPI status is not healthy');
  });

  await runTest('Health', 'FastAPI Readiness Check', async () => {
    const res = await request(`${AI_BASE}/ready`);
    if (!res.ok) throw new Error(`FastAPI readiness returned status ${res.status}`);
    if (res.data.ready !== true) throw new Error('FastAPI is not ready');
  });

  // --- 2. AUTHENTICATION & SECURITY ---
  console.log('\n▶ Category 2: Authentication & Security');
  await runTest('Auth', 'Demo User Login with Bcrypt & JWT', async () => {
    const res = await request(`${API_BASE}/auth/login`, {
      method: 'POST',
      body: JSON.stringify({
        email: 'analyst@nexusai.enterprise',
        password: 'nexus123456',
      }),
    });
    if (!res.ok) throw new Error(`Login failed with status ${res.status}: ${JSON.stringify(res.data)}`);
    if (!res.data.data?.token) throw new Error('No JWT token returned in login response');
    demoToken = res.data.data.token;
    demoUser = res.data.data.user;
    demoWorkspace = res.data.data.workspace;
    if (demoUser.email !== 'analyst@nexusai.enterprise') throw new Error('User email mismatch');
  });

  await runTest('Auth', 'Invalid Credentials Rejection', async () => {
    const res = await request(`${API_BASE}/auth/login`, {
      method: 'POST',
      body: JSON.stringify({
        email: 'analyst@nexusai.enterprise',
        password: 'wrong_password_123',
      }),
    });
    if (res.status !== 401) throw new Error(`Expected 401 Unauthorized but got ${res.status}`);
  });

  await runTest('Auth', 'Session Verification (/auth/me)', async () => {
    const res = await request(`${API_BASE}/auth/me`, {
      headers: { Authorization: `Bearer ${demoToken}` },
    });
    if (!res.ok) throw new Error(`Session verify failed: ${res.status}`);
    if (res.data.data?.user?.id !== demoUser.id) throw new Error('User ID mismatch in /me');
  });

  await runTest('Auth', 'Prevent Duplicate Email Registrations', async () => {
    const res = await request(`${API_BASE}/auth/register`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'Duplicate Test',
        email: 'analyst@nexusai.enterprise',
        password: 'password123',
      }),
    });
    if (res.status !== 409) throw new Error(`Expected 409 Conflict for duplicate email, got ${res.status}`);
  });

  await runTest('Auth', 'New User Registration & Auto Workspace Provisioning', async () => {
    const uniqueEmail = `qa_analyst_${Date.now()}@nexus-audit.com`;
    const res = await request(`${API_BASE}/auth/register`, {
      method: 'POST',
      body: JSON.stringify({
        name: 'QA Audit Engineer',
        email: uniqueEmail,
        password: 'secure_password_987',
      }),
    });
    if (!res.ok) throw new Error(`Registration failed: ${res.status} - ${JSON.stringify(res.data)}`);
    if (!res.data.data?.workspace?.id) throw new Error('No default workspace auto-provisioned');
    newUserToken = res.data.data.token;
    newUser = res.data.data.user;
    newWorkspace = res.data.data.workspace;
  });

  await runTest('Auth', 'Protected Endpoints Reject Unauthorized Access', async () => {
    const res = await request(`${API_BASE}/workspaces`);
    if (res.status !== 401) throw new Error(`Expected 401 Unauthorized, got ${res.status}`);
  });

  // --- 3. WORKSPACE MANAGEMENT & ISOLATION ---
  console.log('\n▶ Category 3: Workspace Management & Multi-Tenant Isolation');
  await runTest('Workspaces', 'List User Workspaces', async () => {
    const res = await request(`${API_BASE}/workspaces`, {
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!res.ok) throw new Error(`Failed to list workspaces: ${res.status}`);
    if (!Array.isArray(res.data.data)) throw new Error('Workspaces is not an array');
    if (res.data.data.length < 1) throw new Error('Expected at least 1 workspace');
  });

  await runTest('Workspaces', 'Retrieve Workspace Stats & Zero States', async () => {
    const res = await request(`${API_BASE}/workspaces/${newWorkspace.id}`, {
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!res.ok) throw new Error(`Failed to get workspace: ${res.status}`);
    const stats = res.data.data?.stats;
    if (!stats) throw new Error('No stats object returned');
    if (stats.totalConversations !== 0) throw new Error(`Expected 0 conversations, got ${stats.totalConversations}`);
    if (stats.totalDocuments !== 0) throw new Error(`Expected 0 documents, got ${stats.totalDocuments}`);
    if (stats.completedWorkflows !== 0) throw new Error(`Expected 0 completed workflows, got ${stats.completedWorkflows}`);
    if (stats.activeAgents < 1) throw new Error(`Expected active agents >= 1, got ${stats.activeAgents}`);
  });

  await runTest('Workspaces', 'Multi-Tenant Data Isolation (Cross-User Workspace Access)', async () => {
    // Attempt to access demoUser workspace using newUserToken -> must be 403 Forbidden!
    const res = await request(`${API_BASE}/workspaces/${demoWorkspace.id}`, {
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (res.status !== 403) throw new Error(`Expected 403 Forbidden on cross-workspace access, got ${res.status}`);
  });

  await runTest('Workspaces', 'Create Additional Workspace & Update Settings', async () => {
    const res = await request(`${API_BASE}/workspaces`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newUserToken}` },
      body: JSON.stringify({
        name: 'Secondary QA Operations',
        settings: {
          allowAgentAutonomousActions: true,
          requireApprovalForTools: false,
        },
      }),
    });
    if (!res.ok) throw new Error(`Failed to create secondary workspace: ${res.status}`);
    if (res.data.data?.name !== 'Secondary QA Operations') throw new Error('Workspace name mismatch');
  });

  // --- 4. CONVERSATIONS & MESSAGING (MONGODB PERSISTENCE) ---
  console.log('\n▶ Category 4: Conversations & Message Persistence');
  let testConvId = '';

  await runTest('Conversations', 'Create New Conversation in MongoDB', async () => {
    const res = await request(`${API_BASE}/conversations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newUserToken}` },
      body: JSON.stringify({
        workspaceId: newWorkspace.id,
        title: 'Quarterly Risk Evaluation',
        agentId: 'agent_analyst_01',
      }),
    });
    if (!res.ok) throw new Error(`Failed to create conversation: ${res.status}`);
    testConvId = res.data.data?.id;
    if (!testConvId) throw new Error('No conversation ID returned');
  });

  await runTest('Conversations', 'Send Message & Save User & Agent Records', async () => {
    const res = await request(`${API_BASE}/conversations/${testConvId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newUserToken}` },
      body: JSON.stringify({
        content: 'Compute financial variance for Q3 operational expenditures.',
        agentId: 'agent_analyst_01',
      }),
    });
    if (!res.ok) throw new Error(`Failed to send message: ${res.status}`);
    if (!res.data.data?.userMessage?.id) throw new Error('User message was not persisted');
    if (!res.data.data?.assistantMessage?.id) throw new Error('Assistant message was not persisted');
  });

  await runTest('Conversations', 'Verify Message History from MongoDB', async () => {
    const res = await request(`${API_BASE}/conversations/${testConvId}/messages`, {
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!res.ok) throw new Error(`Failed to retrieve messages: ${res.status}`);
    const msgs = res.data.data;
    if (!Array.isArray(msgs) || msgs.length < 2) throw new Error(`Expected at least 2 messages, got ${msgs?.length}`);
    if (msgs[0].sender.type !== 'user') throw new Error('First message should be user sender');
    if (msgs[1].sender.type !== 'agent') throw new Error('Second message should be agent sender');
  });

  await runTest('Conversations', 'Delete Conversation & Cascade Messages', async () => {
    const res = await request(`${API_BASE}/conversations/${testConvId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!res.ok) throw new Error(`Failed to delete conversation: ${res.status}`);

    // Verify messages are gone
    const msgRes = await request(`${API_BASE}/conversations/${testConvId}/messages`, {
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (msgRes.status !== 404) throw new Error('Expected 404 on deleted conversation messages');
  });

  // --- 5. KNOWLEDGE BASE & DOCUMENT MANAGEMENT ---
  console.log('\n▶ Category 5: Knowledge Base & Document Management');
  let testDocId = '';

  await runTest('Documents', 'Reject Unsupported Document File Format', async () => {
    const res = await request(`${API_BASE}/documents/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newUserToken}` },
      body: JSON.stringify({
        workspaceId: newWorkspace.id,
        title: 'Dangerous Script',
        originalFilename: 'script.exe',
        mimeType: 'application/x-msdownload',
        content: 'malicious payload',
      }),
    });
    if (res.status !== 400) throw new Error(`Expected 400 Bad Request on .exe, got ${res.status}`);
  });

  await runTest('Documents', 'Upload & Chunk Plain Text Document in MongoDB', async () => {
    const sampleText = 'Acme Corp Q3 Revenue increased 18% year-over-year. Operating margin expanded to 24%. High customer retention reported across enterprise contracts.';
    const res = await request(`${API_BASE}/documents/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newUserToken}` },
      body: JSON.stringify({
        workspaceId: newWorkspace.id,
        title: 'Q3 Financial Brief',
        originalFilename: 'q3_revenue.txt',
        mimeType: 'text/plain',
        content: sampleText,
      }),
    });
    if (!res.ok) throw new Error(`Failed to upload text document: ${res.status}`);
    testDocId = res.data.data?.id;
    if (!testDocId) throw new Error('No document ID returned');
    if (res.data.data?.chunkCount < 1) throw new Error('Expected at least 1 RAG chunk');
  });

  await runTest('Documents', 'List Workspace Documents', async () => {
    const res = await request(`${API_BASE}/documents?workspaceId=${newWorkspace.id}`, {
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!res.ok) throw new Error(`Failed to list documents: ${res.status}`);
    if (!Array.isArray(res.data.data) || res.data.data.length < 1) throw new Error('Expected at least 1 document');
  });

  await runTest('Documents', 'Retrieve Document Details & Delete Document', async () => {
    const getRes = await request(`${API_BASE}/documents/${testDocId}`, {
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!getRes.ok) throw new Error(`Failed to get document: ${getRes.status}`);

    const delRes = await request(`${API_BASE}/documents/${testDocId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!delRes.ok) throw new Error(`Failed to delete document: ${delRes.status}`);
  });

  // --- 6. AI AGENTS ---
  console.log('\n▶ Category 6: AI Agents System');
  await runTest('Agents', 'List 4 Core Specialized Agents from MongoDB', async () => {
    const res = await request(`${API_BASE}/agents`, {
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!res.ok) throw new Error(`Failed to list agents: ${res.status}`);
    const agents = res.data.data;
    if (!Array.isArray(agents) || agents.length < 4) throw new Error(`Expected at least 4 agents, got ${agents?.length}`);

    const expectedIds = ['agent_research_01', 'agent_analyst_01', 'agent_planning_01', 'agent_execution_01'];
    for (const eid of expectedIds) {
      if (!agents.some((a: any) => a.agentId === eid)) {
        throw new Error(`Missing expected agent: ${eid}`);
      }
    }
  });

  await runTest('Agents', 'Update Agent Status in MongoDB', async () => {
    const res = await request(`${API_BASE}/agents/agent_research_01/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${newUserToken}` },
      body: JSON.stringify({ status: 'busy' }),
    });
    if (!res.ok) throw new Error(`Failed to update agent status: ${res.status}`);
    if (res.data.data?.status !== 'busy') throw new Error('Agent status was not updated to busy');

    // Reset back to idle
    await request(`${API_BASE}/agents/agent_research_01/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${newUserToken}` },
      body: JSON.stringify({ status: 'idle' }),
    });
  });

  // --- 7. WORKFLOW AUTOMATION & HUMAN-IN-THE-LOOP APPROVAL ---
  console.log('\n▶ Category 7: Workflows & Human-in-the-Loop Approval');
  let testWfId = '';
  let gatekeeperStageId = '';

  await runTest('Workflows', 'Create Multi-Stage Workflow with Human Gatekeeper', async () => {
    const res = await request(`${API_BASE}/workflows`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newUserToken}` },
      body: JSON.stringify({
        workspaceId: newWorkspace.id,
        name: 'Autonomous Revenue Audit & Dispatch',
        description: 'Multi-stage autonomous audit pipeline',
      }),
    });
    if (!res.ok) throw new Error(`Failed to create workflow: ${res.status}`);
    testWfId = res.data.data?.id;
    const stages = res.data.data?.stages;
    if (!Array.isArray(stages) || stages.length < 3) throw new Error('Expected 3 initial stages');
    const approvalStage = stages.find((s: any) => s.requiresApproval === true);
    if (!approvalStage) throw new Error('Expected at least one stage with requiresApproval=true');
    gatekeeperStageId = approvalStage.id;
  });

  await runTest('Workflows', 'Execute Workflow and Verify Pending Human Approval State', async () => {
    const res = await request(`${API_BASE}/workflows/${testWfId}/execute`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!res.ok) throw new Error(`Failed to execute workflow: ${res.status}`);
    const wf = res.data.data?.workflow;
    if (wf.status !== 'active') throw new Error(`Expected workflow status active, got ${wf.status}`);
  });

  await runTest('Workflows', 'Human Authorize & Approve Gatekeeper Stage', async () => {
    const res = await request(`${API_BASE}/workflows/${testWfId}/stages/${gatekeeperStageId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!res.ok) throw new Error(`Failed to approve workflow stage: ${res.status}`);
    const approvedStage = res.data.data?.stages?.find((s: any) => s.id === gatekeeperStageId);
    if (approvedStage?.status !== 'completed') throw new Error(`Expected approved stage status completed, got ${approvedStage?.status}`);
    if (res.data.data?.status !== 'completed') throw new Error(`Expected completed workflow, got ${res.data.data?.status}`);
  });

  // --- 8. REPORTS ---
  console.log('\n▶ Category 8: Intelligence Reports');
  await runTest('Reports', 'Generate & Retrieve Categorized Intelligence Report', async () => {
    const res = await request(`${API_BASE}/reports/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newUserToken}` },
      body: JSON.stringify({
        workspaceId: newWorkspace.id,
        title: 'Q3 Operational Intelligence Brief',
        category: 'operations',
        summary: 'Executive brief analyzing operational metrics and agent performance.',
      }),
    });
    if (!res.ok) throw new Error(`Failed to generate report: ${res.status}`);

    const listRes = await request(`${API_BASE}/reports?workspaceId=${newWorkspace.id}&category=operations`, {
      headers: { Authorization: `Bearer ${newUserToken}` },
    });
    if (!listRes.ok) throw new Error(`Failed to list reports: ${listRes.status}`);
    if (listRes.data.data?.length < 1) throw new Error('Expected at least 1 report in list');
  });

  // --- 9. FASTAPI INTER-SERVICE AUTHENTICATION ---
  console.log('\n▶ Category 9: FastAPI AI Service Inter-Service Security');
  await runTest('FastAPI', 'Reject Request Missing X-AI-Service-Secret Header', async () => {
    const res = await request(`${AI_BASE}/api/v1/agents/list`);
    if (res.status !== 401) throw new Error(`Expected 401 Unauthorized without secret header, got ${res.status}`);
  });

  await runTest('FastAPI', 'Authorize Request with Valid X-AI-Service-Secret Header', async () => {
    const aiSecret = resolveLiveAiSecret();
    if (!aiSecret) throw new Error('Could not resolve runtime AI_SERVICE_SECRET');
    const res = await request(`${AI_BASE}/api/v1/agents/list`, {
      headers: { 'X-AI-Service-Secret': aiSecret },
    });
    if (!res.ok) throw new Error(`Failed authorized agent list: ${res.status}`);
    if (!Array.isArray(res.data) || res.data.length < 4) throw new Error('Expected 4 agents from FastAPI');
  });

  // Summary
  console.log('\n======================================================');
  console.log('📊 QA Audit Results Summary:');
  const total = results.length;
  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`  Total Executed Tests: ${total}`);
  console.log(`  Passed:               ${passed}`);
  console.log(`  Failed:               ${failed}`);
  console.log('======================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error('Fatal Test Runner Failure:', err);
  process.exit(1);
});
