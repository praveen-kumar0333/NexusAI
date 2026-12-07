import { Router } from 'express';
import {
  listAgents,
  listRegisteredTools,
  getAgent,
  updateAgentStatus,
  toggleAgentEnabled,
  executeSingleAgentTask,
  startOrchestrationExecution,
  listOrchestrationExecutions,
  getOrchestrationExecution,
  getOrchestrationActivities,
  cancelOrchestrationExecution,
  getOrchestrationCheckpoint,
  resumeOrchestrationExecution,
} from '../controllers/agentController.ts';
import { authenticateToken } from '../middleware/auth.ts';

const router = Router();

router.use(authenticateToken as any);

// Multi-agent LangGraph orchestration routes (must come before /:id)
router.get('/tools', listRegisteredTools as any);
router.post('/executions', startOrchestrationExecution as any);
router.get('/executions', listOrchestrationExecutions as any);
router.get('/executions/:executionId', getOrchestrationExecution as any);
router.get('/executions/:executionId/activities', getOrchestrationActivities as any);
router.get('/executions/:executionId/checkpoint', getOrchestrationCheckpoint as any);
router.post('/executions/:executionId/resume', resumeOrchestrationExecution as any);
router.post('/executions/:executionId/cancel', cancelOrchestrationExecution as any);

// Specialist agent management routes
router.get('/', listAgents as any);
router.get('/:id', getAgent as any);
router.patch('/:id/status', updateAgentStatus as any);
router.patch('/:id/toggle', toggleAgentEnabled as any);
router.post('/:id/execute', executeSingleAgentTask as any);

export default router;
