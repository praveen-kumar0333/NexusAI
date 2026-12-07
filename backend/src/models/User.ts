import mongoose, { Document as MongooseDoc, Schema } from 'mongoose';

export interface IUser extends MongooseDoc {
  name: string;
  email: string;
  passwordHash: string;
  role: 'superadmin' | 'admin' | 'analyst' | 'member';
  avatarUrl?: string;
  activeWorkspaceId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: {
      type: String,
      enum: ['superadmin', 'admin', 'analyst', 'member'],
      default: 'member',
    },
    avatarUrl: { type: String, default: '' },
    activeWorkspaceId: { type: String, default: '' },
  },
  { timestamps: true }
);

export const UserModel = mongoose.models.User || mongoose.model<IUser>('User', UserSchema);
