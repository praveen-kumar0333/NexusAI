/**
 * NexusAI Stage 3 - Full-Stack End-to-End API & LangGraph Verification Suite
 * Covers:
 * - All 5 Specialist Agents seeded & listed in MongoDB
 * - Exact Stage 3 Business Report Scenario (Product Alpha 500k, Beta 300k, Prev 700k, Curr 800k -> 14.29%)
 * - Live asynchronous execution polling & intermediate activities endpoint
 * - Tool calls verification & source citations
 * - MongoDB execution history persistence
 * - Workspace isolation (User B blocked from User A executions & data)
 * - Unauthorized (401) & Invalid input (400) & Duplicate submission (409) checks
 * - Execution cancellation endpoint
 * - Agent enable/disable toggle & single-agent task execution
 * - AI Assistant Multi-Agent Orchestrator mode ('orchestrated')
 */

const BASE_URL = 'http://127.0.0.1:3000/api/v1';

async function apiReq(path: string, options: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, json };
}

function assert(cond: any, msg: string) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runE2E() {
  let passed = 0;
  const pass = (name: string, detail = '') => {
    passed++;
    console.log(`[PASS] ${name}${detail ? ' -> ' + detail : ''}`);
  };

  const ts = Date.now();
  const emailA = `stage3_a_${ts}@nexusai.test`;
  const emailB = `stage3_b_${ts}@nexusai.test`;

  // 1. Register User A & User B
  const regA = await apiReq('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Stage3 Alpha User', email: emailA, password: 'Password123!' }),
  });
  assert(regA.ok && regA.json.data?.token, 'Register User A failed');
  const tokenA = regA.json.data.token;
  const wsA = regA.json.data.workspace.id;
  pass('User A registered with Workspace A', wsA);

  const regB = await apiReq('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Stage3 Beta User', email: emailB, password: 'Password123!' }),
  });
  assert(regB.ok && regB.json.data?.token, 'Register User B failed');
  const tokenB = regB.json.data.token;
  const wsB = regB.json.data.workspace.id;
  pass('User B registered with Workspace B', wsB);

  // 2. Unauthorized check
  const unauth = await apiReq('/agents/executions?workspaceId=' + wsA);
  assert(unauth.status === 401, `Expected 401 for unauthenticated request, got ${unauth.status}`);
  pass('Security: Unauthenticated request rejected (401)');

  // 3. Verify all 5 Stage 3 specialist agents exist in MongoDB
  const agentsRes = await apiReq('/agents', {}, tokenA);
  assert(agentsRes.ok && Array.isArray(agentsRes.json.data), 'List agents failed');
  const agentIds = agentsRes.json.data.map((a: any) => a.agentId);
  for (const requiredId of [
    'agent_planning_01',
    'agent_research_01',
    'agent_analyst_01',
    'agent_report_01',
    'agent_reviewer_01',
  ]) {
    assert(agentIds.includes(requiredId), `Missing specialist agent: ${requiredId}`);
  }
  pass('All 5 Stage 3 specialist agents seeded in MongoDB', agentIds.join(', '));

  // 4. Verify registered tools endpoint
  const toolsRes = await apiReq('/agents/tools', {}, tokenA);
  assert(toolsRes.ok && toolsRes.json.data.length >= 6, 'Expected >= 6 tools registered');
  pass('Registered tools endpoint verified', `${toolsRes.json.data.length} tools`);

  // 5. Upload exact Stage 3 business report into Workspace A
  const reportText =
    'Product Alpha generated revenue of 500000 rupees in October. ' +
    'Product Beta generated revenue of 300000 rupees in October. ' +
    'Previous month total revenue was 700000 rupees. ' +
    'Current month total revenue is 800000 rupees.';

  const uploadRes = await apiReq(
    '/documents/upload',
    {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: wsA,
        title: 'October Financial Performance Report',
        originalFilename: 'october_performance_report.txt',
        mimeType: 'text/plain',
        content: reportText,
      }),
    },
    tokenA
  );
  assert(uploadRes.ok && uploadRes.json.data?.indexingStatus === 'indexed', 'Document upload/indexing failed');
  pass('Uploaded & indexed Stage 3 business report in Workspace A');

  // 6. Invalid request validation
  const invalidReq = await apiReq(
    '/agents/executions',
    {
      method: 'POST',
      body: JSON.stringify({ workspaceId: wsA, request: '' }),
    },
    tokenA
  );
  assert(invalidReq.status === 400, `Expected 400 on empty request, got ${invalidReq.status}`);
  pass('Validation: Empty orchestration request rejected (400)');

  // 7. Launch async LangGraph orchestration & test duplicate guard
  const prompt =
    'Analyze this business report, identify the best-performing product, calculate monthly revenue growth, and prepare an executive summary.';
  const startRes = await apiReq(
    '/agents/executions',
    {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: wsA,
        request: prompt,
        waitForCompletion: false,
      }),
    },
    tokenA
  );
  assert(startRes.status === 201 && startRes.json.data?.executionId, 'Failed to start orchestration');
  const executionId = startRes.json.data.executionId;
  pass('Started asynchronous LangGraph orchestration', executionId);

  // Duplicate submission test while running / within 2.5s
  const dupRes = await apiReq(
    '/agents/executions',
    {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: wsA,
        request: prompt,
      }),
    },
    tokenA
  );
  assert(dupRes.status === 409, `Expected 409 duplicate guard, got ${dupRes.status}`);
  pass('Duplicate submission guard verified (409)');

  // 8. Poll execution until completed
  let finalExec: any = null;
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 800));
    const poll = await apiReq(`/agents/executions/${executionId}`, {}, tokenA);
    assert(poll.ok, 'Polling execution failed');
    const ex = poll.json.data;
    if (['completed', 'failed', 'cancelled'].includes(ex.status)) {
      finalExec = ex;
      break;
    }
  }
  assert(finalExec && finalExec.status === 'completed', `Execution did not complete: ${finalExec?.status} ${finalExec?.error}`);
  pass('LangGraph execution completed end-to-end', `steps=${finalExec.stepCount}`);

  // Verify exact business findings
  const responseLower = (finalExec.finalResponse || '').toLowerCase();
  assert(responseLower.includes('product alpha'), 'Final response missing Product Alpha');
  assert(
    finalExec.finalResponse.includes('14.29') || finalExec.finalResponse.includes('14.28'),
    'Final response missing 14.29% monthly growth calculation'
  );
  assert(finalExec.sources && finalExec.sources.length >= 1, 'Missing document source citations');
  assert(finalExec.toolCalls && finalExec.toolCalls.length >= 2, 'Expected multiple tool calls');
  assert(finalExec.reviewSummary && finalExec.reviewSummary.approved === true, 'Reviewer did not approve');
  pass('Verified mandatory scenario output: Product Alpha + 14.29% growth + citations + Reviewer approval');

  // 9. Activities endpoint
  const actRes = await apiReq(`/agents/executions/${executionId}/activities`, {}, tokenA);
  assert(actRes.ok && actRes.json.data?.activities?.length >= 5, 'Expected >= 5 agent activities');
  pass('Intermediate activities endpoint verified', `${actRes.json.data.activities.length} activities`);

  // 10. Execution history persistence
  const histRes = await apiReq(`/agents/executions?workspaceId=${wsA}`, {}, tokenA);
  assert(
    histRes.ok && histRes.json.data.some((e: any) => e.executionId === executionId),
    'Execution not found in persisted MongoDB history'
  );
  pass('Execution persisted in MongoDB workspace history');

  // 11. Workspace Isolation: User B cannot access User A's execution or documents
  const crossAccessExec = await apiReq(`/agents/executions/${executionId}`, {}, tokenB);
  assert(crossAccessExec.status === 403, `Expected 403 cross-user execution access, got ${crossAccessExec.status}`);
  const crossAccessActs = await apiReq(`/agents/executions/${executionId}/activities`, {}, tokenB);
  assert(crossAccessActs.status === 403, `Expected 403 cross-user activities access, got ${crossAccessActs.status}`);
  const crossStartWsA = await apiReq(
    '/agents/executions',
    {
      method: 'POST',
      body: JSON.stringify({ workspaceId: wsA, request: 'Try stealing wsA docs' }),
    },
    tokenB
  );
  assert(crossStartWsA.status === 403, `Expected 403 cross-workspace launch, got ${crossStartWsA.status}`);
  pass('Security: Cross-user & cross-workspace isolation enforced (403)');

  // 12. Cancel running execution
  const cancelTarget = await apiReq(
    '/agents/executions',
    {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: wsA,
        request: 'Analyze revenue trends and prepare a long operational risk audit for cancellation test.',
        waitForCompletion: false,
      }),
    },
    tokenA
  );
  assert(cancelTarget.status === 201, 'Failed to start cancellable execution');
  const cancelExecId = cancelTarget.json.data.executionId;
  const cancelRes = await apiReq(`/agents/executions/${cancelExecId}/cancel`, { method: 'POST' }, tokenA);
  assert(cancelRes.ok && cancelRes.json.data.status === 'cancelled', 'Cancel execution failed');
  pass('Execution cancellation verified', cancelExecId);

  // 13. Agent enable/disable toggle & single-agent task execution
  const disableRes = await apiReq(
    '/agents/agent_reviewer_01/toggle',
    { method: 'PATCH', body: JSON.stringify({ enabled: false }) },
    tokenA
  );
  assert(disableRes.ok && disableRes.json.data.enabled === false && disableRes.json.data.status === 'offline', 'Disable toggle failed');
  const enableRes = await apiReq(
    '/agents/agent_reviewer_01/toggle',
    { method: 'PATCH', body: JSON.stringify({ enabled: true }) },
    tokenA
  );
  assert(enableRes.ok && enableRes.json.data.enabled === true && enableRes.json.data.status === 'idle', 'Enable toggle failed');
  pass('Agent enable/disable toggle persisted in MongoDB');

  const singleRes = await apiReq(
    '/agents/agent_planning_01/execute',
    {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: wsA,
        description: 'Plan a revenue review for Q4.',
      }),
    },
    tokenA
  );
  assert(singleRes.ok && singleRes.json.data.status === 'completed', 'Single agent execute failed');
  pass('Single specialist task execution verified');

  // 14. AI Assistant Multi-Agent Orchestrator mode ('orchestrated')
  const convRes = await apiReq(
    '/conversations',
    {
      method: 'POST',
      body: JSON.stringify({ workspaceId: wsA, title: 'Stage 3 Orchestrated Chat' }),
    },
    tokenA
  );
  assert(convRes.ok && convRes.json.data?.id, 'Create conversation failed');
  const convId = convRes.json.data.id;

  const chatRes = await apiReq(
    `/conversations/${convId}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({
        content: 'Identify the top product and compute monthly revenue growth from our October report.',
        mode: 'orchestrated',
      }),
    },
    tokenA
  );
  assert(chatRes.ok && chatRes.json.data?.assistantMessage?.mode === 'orchestrated', 'Orchestrated chat mode failed');
  const replyText = chatRes.json.data.assistantMessage.content;
  assert(replyText.toLowerCase().includes('product alpha'), 'Assistant orchestrated reply missing Product Alpha');
  assert(replyText.includes('14.29') || replyText.includes('14.28'), 'Assistant orchestrated reply missing 14.29%');
  pass('AI Assistant Multi-Agent Orchestrator mode verified end-to-end');

  console.log(`\nALL STAGE 3 E2E TESTS PASSED: ${passed}/${passed}`);
}

runE2E().catch((err) => {
  console.error('❌ E2E TEST FAILED:', err);
  process.exit(1);
});
