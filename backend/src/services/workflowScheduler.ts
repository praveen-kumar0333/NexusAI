import crypto from 'crypto';
import { WorkflowModel, IWorkflow } from '../models/Workflow.ts';
import { ScheduledJobModel } from '../models/ScheduledJob.ts';
import { UserModel } from '../models/User.ts';
import { startWorkflowExecution } from './workflowEngine.ts';

export function isValidTimezone(tz: string): boolean {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function computeNextOccurrence(
  baseDate: Date,
  recurrence: 'once' | 'daily' | 'weekly' | 'monthly'
): Date | null {
  if (recurrence === 'once') return null;
  const next = new Date(baseDate.getTime());
  if (recurrence === 'daily') {
    next.setUTCDate(next.getUTCDate() + 1);
    return next;
  }
  if (recurrence === 'weekly') {
    next.setUTCDate(next.getUTCDate() + 7);
    return next;
  }
  if (recurrence === 'monthly') {
    next.setUTCMonth(next.getUTCMonth() + 1);
    return next;
  }
  return null;
}

export async function syncWorkflowScheduleJob(
  workflow: IWorkflow,
  userName?: string
): Promise<void> {
  const workflowId = workflow._id.toString();

  // Cancel any existing pending scheduled jobs for this workflow
  await ScheduledJobModel.updateMany(
    { workflowId, status: 'pending' },
    { $set: { status: 'cancelled' } }
  );

  const sched = workflow.triggerConfig?.schedule;
  if (
    workflow.triggerType !== 'scheduled' ||
    workflow.status !== 'active' ||
    !sched ||
    sched.enabled === false
  ) {
    return;
  }

  const timezone = sched.timezone && isValidTimezone(sched.timezone) ? sched.timezone : 'UTC';
  const recurrence = sched.recurrence || 'once';
  const targetRaw = sched.nextRunAt || sched.runAt;
  if (!targetRaw) return;

  const scheduledFor = new Date(targetRaw);
  if (Number.isNaN(scheduledFor.getTime())) return;

  let ownerName = userName || 'Scheduler';
  if (!userName && workflow.createdBy) {
    const owner = await UserModel.findById(workflow.createdBy).catch(() => null);
    if (owner?.name) ownerName = owner.name;
  }

  const lockKey = `${workflowId}_${scheduledFor.getTime()}`;
  const existing = await ScheduledJobModel.findOne({ lockKey });
  if (existing && existing.status !== 'cancelled') {
    return;
  }

  await ScheduledJobModel.findOneAndUpdate(
    { lockKey },
    {
      $set: {
        jobId: existing?.jobId || `job_${crypto.randomBytes(6).toString('hex')}`,
        workflowId,
        workflowName: workflow.name,
        workspaceId: workflow.workspaceId,
        userId: workflow.createdBy,
        userName: ownerName,
        scheduledFor,
        timezone,
        recurrence,
        lockKey,
        status: 'pending',
        lastError: null,
      },
    },
    { upsert: true, new: true }
  );
}

class WorkflowSchedulerService {
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, 2500);
    // Run an immediate startup check
    setTimeout(() => {
      void this.tick();
    }, 800);
    console.log('⏰ [WorkflowScheduler] Persistent MongoDB job scheduler active.');
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick() {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const now = new Date();
      const dueJobs = await ScheduledJobModel.find({
        status: 'pending',
        scheduledFor: { $lte: now },
      })
        .sort({ scheduledFor: 1 })
        .limit(10);

      for (const job of dueJobs) {
        // Atomic claim prevents duplicate execution across workers/restarts
        const claimed = await ScheduledJobModel.findOneAndUpdate(
          { jobId: job.jobId, status: 'pending' },
          { $set: { status: 'dispatched', dispatchedAt: new Date() } },
          { new: true }
        );
        if (!claimed) continue;

        try {
          const wf = await WorkflowModel.findById(claimed.workflowId);
          if (!wf || wf.status !== 'active' || wf.triggerType !== 'scheduled') {
            claimed.status = 'cancelled';
            claimed.lastError = 'Workflow is no longer active for scheduled execution.';
            claimed.completedAt = new Date();
            await claimed.save();
            continue;
          }

          const execDoc = await startWorkflowExecution({
            workflow: wf,
            userId: claimed.userId,
            userName: claimed.userName,
            triggeredBy: 'scheduled',
            triggerContext: {
              jobId: claimed.jobId,
              scheduledFor: claimed.scheduledFor.toISOString(),
              timezone: claimed.timezone,
              recurrence: claimed.recurrence,
            },
          });

          claimed.status = 'completed';
          claimed.executionId = execDoc.executionId;
          claimed.completedAt = new Date();
          await claimed.save();

          // Schedule next occurrence if recurring using atomic update to avoid VersionError races
          const nextDate = computeNextOccurrence(claimed.scheduledFor, claimed.recurrence);
          if (wf.triggerConfig?.schedule) {
            const updatedWf = await WorkflowModel.findByIdAndUpdate(
              wf._id,
              {
                $set: {
                  'triggerConfig.schedule.lastRunAt': new Date(),
                  'triggerConfig.schedule.nextRunAt': nextDate,
                },
              },
              { new: true }
            );
            if (nextDate && updatedWf) {
              await syncWorkflowScheduleJob(updatedWf, claimed.userName);
            }
          }
        } catch (err: any) {
          claimed.status = 'failed';
          claimed.lastError = err.message;
          claimed.completedAt = new Date();
          await claimed.save();
        }
      }
    } catch (err: any) {
      console.warn('[WorkflowScheduler] Tick warning:', err.message);
    } finally {
      this.isTicking = false;
    }
  }
}

export const workflowScheduler = new WorkflowSchedulerService();
