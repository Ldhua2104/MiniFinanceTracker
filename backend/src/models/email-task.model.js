import mongoose from 'mongoose';
import { schemaOptions } from './model-options.js';

const emailTaskSchema = new mongoose.Schema({
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  recipientUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  subject: { type: String, required: true, trim: true, maxlength: 160 },
  bodyHtml: { type: String, required: true, maxlength: 20000 },
  bodyText: { type: String, default: '', maxlength: 10000 },
  scheduleType: { type: String, enum: ['once', 'daily', 'weekly', 'monthly'], required: true },
  timeZone: { type: String, default: 'UTC', maxlength: 64 },
  localTime: { type: String, default: '', match: /^(?:|(?:[01]\d|2[0-3]):[0-5]\d)$/ },
  dayOfWeek: { type: Number, default: null, min: 0, max: 6 },
  dayOfMonth: { type: Number, default: null, min: 1, max: 31 },
  monthlyRule: { type: String, enum: ['date', 'last-day'], default: 'date' },
  status: { type: String, enum: ['scheduled', 'paused', 'completed', 'failed', 'cancelled'], default: 'scheduled', required: true },
  nextRunAt: { type: Date, default: null },
  retryAt: { type: Date, default: null },
  attempts: { type: Number, min: 0, max: 3, default: 0 },
  leaseUntil: { type: Date, default: null },
  workerId: { type: String, default: null, maxlength: 100 },
  lastDeliveryStatus: { type: String, enum: ['queued', 'sending', 'accepted', 'sent', 'delayed', 'delivered', 'bounced', 'complained', 'suppressed', 'failed', 'skipped'], default: 'queued' },
  lastErrorCode: { type: String, default: '', maxlength: 100 },
  lastSentAt: { type: Date, default: null }
}, schemaOptions);

emailTaskSchema.index({ status: 1, nextRunAt: 1, retryAt: 1 }, { name: 'email_tasks_due' });
emailTaskSchema.index({ recipientUserId: 1, createdAt: -1 }, { name: 'email_tasks_recipient_created' });

export const EmailTask = mongoose.model('EmailTask', emailTaskSchema);
