import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export interface IWorkspaceMember {
  userId: string;
  role: 'owner' | 'admin' | 'editor' | 'viewer';
  joinedAt: Date;
}

export interface IWorkspace extends MongooseDoc {
  name: string;
  slug: string;
  ownerId: string;
  members: IWorkspaceMember[];
  settings: {
    allowAgentAutonomousActions: boolean;
    requireApprovalForTools: boolean;
    defaultModel: string;
    maxContextTokens: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

const WorkspaceSchema = new Schema<IWorkspace>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    ownerId: { type: String, required: true },
    members: [
      {
        userId: { type: String, required: true },
        role: {
          type: String,
          enum: ['owner', 'admin', 'editor', 'viewer'],
          default: 'editor',
        },
        joinedAt: { type: Date, default: Date.now },
      },
    ],
    settings: {
      allowAgentAutonomousActions: { type: Boolean, default: false },
      requireApprovalForTools: { type: Boolean, default: true },
      defaultModel: { type: String, default: 'gemini-2.5-flash' },
      maxContextTokens: { type: Number, default: 8192 },
    },
  },
  { timestamps: true }
);

export const WorkspaceModel =
  mongoose.models.Workspace || mongoose.model<IWorkspace>('Workspace', WorkspaceSchema);
