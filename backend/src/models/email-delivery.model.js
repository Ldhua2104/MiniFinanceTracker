import mongoose from 'mongoose';
import { schemaOptions } from './model-options.js';

const emailDeliverySchema = new mongoose.Schema({
  taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'EmailTask', required: true },
  recipientUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  occurrenceAt: { type: Date, required: true },
  status: { type: String, enum: ['sending', 'accepted', 'sent', 'delayed', 'delivered', 'bounced', 'complained', 'suppressed', 'failed', 'skipped'], default: 'sending', required: true },
  attempts: { type: Number, min: 0, max: 3, default: 0 },
  providerEmailId: { type: String, default: '', maxlength: 200 },
  errorCode: { type: String, default: '', maxlength: 100 },
  idempotencyKey: { type: String, required: true, maxlength: 128 },
  sentAt: { type: Date, default: null },
  lastProviderEventAt: { type: Date, default: null },
  lastProviderEventType: { type: String, default: '', maxlength: 100 }
}, schemaOptions);

emailDeliverySchema.index({ taskId: 1, occurrenceAt: 1 }, { unique: true, name: 'email_deliveries_task_occurrence_unique' });
emailDeliverySchema.index({ createdAt: -1, _id: -1 }, { name: 'email_deliveries_created' });

export const EmailDelivery = mongoose.model('EmailDelivery', emailDeliverySchema);
