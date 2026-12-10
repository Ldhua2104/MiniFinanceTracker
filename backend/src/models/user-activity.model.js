import mongoose from 'mongoose';
import { schemaOptions } from './model-options.js';

const userActivitySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  lastSeenAt: { type: Date, required: true, default: Date.now }
}, schemaOptions);

userActivitySchema.index({ userId: 1, date: 1 }, { unique: true, name: 'user_activity_user_date_unique' });
userActivitySchema.index({ date: 1 }, { name: 'user_activity_date' });

export const UserActivity = mongoose.model('UserActivity', userActivitySchema);
