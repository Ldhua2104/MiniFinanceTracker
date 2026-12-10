import mongoose from 'mongoose';
import { schemaOptions } from './model-options.js';

const adminAuditLogSchema = new mongoose.Schema({
  actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  targetUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  action: { type: String, enum: ['account_status_changed'], required: true },
  previousStatus: { type: String, enum: ['active', 'disabled'], required: true },
  newStatus: { type: String, enum: ['active', 'disabled'], required: true },
  requestId: { type: String, default: '', maxlength: 100 }
}, schemaOptions);

adminAuditLogSchema.index({ createdAt: -1, _id: -1 }, { name: 'admin_audit_created' });
adminAuditLogSchema.index({ targetUserId: 1, createdAt: -1 }, { name: 'admin_audit_target_created' });

export const AdminAuditLog = mongoose.model('AdminAuditLog', adminAuditLogSchema);
