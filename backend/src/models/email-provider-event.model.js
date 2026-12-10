import mongoose from 'mongoose';
import { schemaOptions } from './model-options.js';

const emailProviderEventSchema = new mongoose.Schema({
  providerEventId: { type: String, required: true, maxlength: 120 },
  deliveryId: { type: mongoose.Schema.Types.ObjectId, ref: 'EmailDelivery', required: true },
  eventType: { type: String, required: true, maxlength: 100 },
  occurredAt: { type: Date, required: true }
}, schemaOptions);

emailProviderEventSchema.index({ providerEventId: 1 }, { unique: true, name: 'email_provider_event_id_unique' });
emailProviderEventSchema.index({ deliveryId: 1, occurredAt: 1 }, { name: 'email_provider_events_delivery' });

export const EmailProviderEvent = mongoose.model('EmailProviderEvent', emailProviderEventSchema);
