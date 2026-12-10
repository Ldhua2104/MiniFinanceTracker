import mongoose from 'mongoose';
import { schemaOptions } from './model-options.js';

const emailDraftSchema = new mongoose.Schema({
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  recipientUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  subject: { type: String, default: '', trim: true, maxlength: 160 },
  bodyHtml: { type: String, default: '', maxlength: 20000 }
}, schemaOptions);

emailDraftSchema.index({ createdBy: 1, updatedAt: -1 }, { name: 'email_drafts_admin_updated' });

export const EmailDraft = mongoose.model('EmailDraft', emailDraftSchema);
