import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export interface IScheduledJob extends MongooseDoc {
  jobId: string;
  workflowId: string;
  workflowName: string;
  workspaceId: string;
  userId: string;
  userName: string;
  scheduledFor: Date;
  timezone: string;
  recurrence: 'once' | 'daily' | 'weekly' | 'monthly';
  lockKey: string;
  status: 'pending' | 'dispatched' | 'completed' | 'failed' | 'cancelled';
  executionId?: string | null;
  lastError?: string | null;
  dispatchedAt?: Date | null;
  completedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ScheduledJobSchema = new Schema<IScheduledJob>(
  {
    jobId: { type: String, required: true, unique: true, index: true },
    workflowId: { type: String, required: true, index: true },
    workflowName: { type: String, required: true },
    workspaceId: { type: String, required: true, index: true },
    userId: { type: String, required: true },
    userName: { type: String, required: true },
    scheduledFor: { type: Date, required: true, index: true },
    timezone: { type: String, default: 'UTC' },
    recurrence: {
      type: String,
      enum: ['once', 'daily', 'weekly', 'monthly'],
      default: 'once',
    },
    lockKey: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ['pending', 'dispatched', 'completed', 'failed', 'cancelled'],
      default: 'pending',
      index: true,
    },
    executionId: { type: String, default: null },
    lastError: { type: String, default: null },
    dispatchedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

ScheduledJobSchema.index({ status: 1, scheduledFor: 1 });

export const ScheduledJobModel =
  mongoose.models.ScheduledJob ||
  mongoose.model<IScheduledJob>('ScheduledJob', ScheduledJobSchema);
