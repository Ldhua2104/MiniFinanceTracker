import mongoose from 'mongoose';
import { CURRENCIES } from '../domain/constants.js';
import { schemaOptions } from './model-options.js';

const userProfileSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  username: { type: String, required: true, trim: true, default: 'Default User', maxlength: 60 },
  avatarPath: { type: String, default: '', maxlength: 180, match: /^$|^\/api\/v1\/auth\/avatars\/[a-f\d-]{36}\.(?:png|jpg|webp|gif)$/i },
  baseCurrency: { type: String, enum: CURRENCIES, default: 'USD', required: true },
  timezone: { type: String, default: 'UTC', required: true, maxlength: 64 },
  interfaceLanguage: { type: String, enum: ['en', 'zh'], default: 'en', required: true },
  emailAlertsEnabled: { type: Boolean, default: false },
  emailReminderIntervalDays: { type: Number, enum: [3, 7, 14, 30], default: 7 },
  emailReminderTime: { type: String, default: '18:00', match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  emailReminderLastSentAt: { type: Date, default: null },
  emailReminderLastLocalDate: { type: String, default: '', match: /^$|^\d{4}-\d{2}-\d{2}$/ },
  emailReminderRetryAt: { type: Date, default: null },
  emailReminderAttempts: { type: Number, min: 0, max: 3, default: 0 }
}, schemaOptions);

userProfileSchema.index({ userId: 1 }, { unique: true, name: 'user_profiles_user_unique' });

export const UserProfile = mongoose.model('UserProfile', userProfileSchema);
