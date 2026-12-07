import { Router } from 'express';
import {
  listWorkflows,
  createWorkflow,
  getWorkflow,
  updateWorkflow,
  duplicateWorkflow,
  deleteWorkflow,
  executeWorkflow,
  triggerWorkflowByUserRequest,
  listWorkflowExecutions,
  getWorkflowExecution,
  pauseExecutionAction,
  resumeExecutionAction,
  retryExecutionAction,
  cancelExecutionAction,
  listScheduledJobs,
  approveStage,
} from '../controllers/workflowController.ts';
import { authenticateToken } from '../middleware/auth.ts';

const router = Router();

router.use(authenticateToken as any);

// Workflow execution, scheduler, and trigger routes (must precede /:id)
router.get('/executions', listWorkflowExecutions as any);
router.get('/executions/:executionId', getWorkflowExecution as any);
router.post('/executions/:executionId/pause', pauseExecutionAction as any);
router.post('/executions/:executionId/resume', resumeExecutionAction as any);
router.post('/executions/:executionId/retry', retryExecutionAction as any);
router.post('/executions/:executionId/cancel', cancelExecutionAction as any);
router.get('/scheduled-jobs', listScheduledJobs as any);
router.post('/trigger-by-request', triggerWorkflowByUserRequest as any);

// Workflow definition CRUD & execution
router.get('/', listWorkflows as any);
router.post('/', createWorkflow as any);
router.get('/:id', getWorkflow as any);
router.patch('/:id', updateWorkflow as any);
router.post('/:id/duplicate', duplicateWorkflow as any);
router.delete('/:id', deleteWorkflow as any);
router.post('/:id/execute', executeWorkflow as any);
router.post('/:id/stages/:stageId/approve', approveStage as any);

export default router;
