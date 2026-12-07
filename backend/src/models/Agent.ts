import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export interface IAgent extends MongooseDoc {
  agentId: string;
  name: string;
  role: string;
  description: string;
  avatarIcon: string;
  status: 'idle' | 'busy' | 'offline';
  enabled: boolean;
  capabilities: string[];
  systemPromptPreset?: string;
  isCustom: boolean;
  workspaceId?: string;
  metrics: {
    tasksCompleted: number;
    successRate: number;
    lastActiveAt?: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const AgentSchema = new Schema<IAgent>(
  {
    agentId: { type: String, required: true, unique: true },
    name: { type: String, required: true, trim: true },
    role: { type: String, required: true },
    description: { type: String, required: true },
    avatarIcon: { type: String, default: 'Bot' },
    status: {
      type: String,
      enum: ['idle', 'busy', 'offline'],
      default: 'idle',
    },
    enabled: { type: Boolean, default: true },
    capabilities: [{ type: String }],
    systemPromptPreset: { type: String },
    isCustom: { type: Boolean, default: false },
    workspaceId: { type: String },
    metrics: {
      tasksCompleted: { type: Number, default: 0 },
      successRate: { type: Number, default: 100 },
      lastActiveAt: { type: Date, default: Date.now },
    },
  },
  { timestamps: true }
);

export const AgentModel =
  mongoose.models.Agent || mongoose.model<IAgent>('Agent', AgentSchema);
