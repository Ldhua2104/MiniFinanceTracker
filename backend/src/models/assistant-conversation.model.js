import mongoose from 'mongoose';
import { schemaOptions } from './model-options.js';

const messageSchema = new mongoose.Schema({
  id: { type: String, required: true, maxlength: 80 },
  role: { type: String, enum: ['user', 'assistant'], required: true },
  content: { type: String, default: '', maxlength: 8000 },
  images: { type: [String], default: [], maxlength: 4 },
  report: { type: mongoose.Schema.Types.Mixed, default: undefined },
  incomplete: { type: Boolean, default: false },
  undoActionKey: { type: String, default: '', maxlength: 80 },
  createdAt: { type: Date, required: true }
}, { _id: false, strict: 'throw' });

const usageSchema = new mongoose.Schema({
  inputTokens: { type: Number, default: 0, min: 0 },
  outputTokens: { type: Number, default: 0, min: 0 },
  totalTokens: { type: Number, default: 0, min: 0 },
  modelId: { type: String, default: '', maxlength: 80 },
  modelName: { type: String, default: '', maxlength: 120 },
  createdAt: { type: Date, required: true }
}, { _id: false, strict: 'throw' });

const assistantConversationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  conversationId: { type: String, required: true, maxlength: 80 },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  createdAt: { type: Date, required: true },
  messages: { type: [messageSchema], default: [] },
  tokenUsage: { type: [usageSchema], default: [] }
}, schemaOptions);

assistantConversationSchema.index({ userId: 1, conversationId: 1 }, { unique: true, name: 'assistant_conversations_user_id_unique' });
assistantConversationSchema.index({ userId: 1, updatedAt: -1 }, { name: 'assistant_conversations_user_updated' });

export const AssistantConversation = mongoose.model('AssistantConversation', assistantConversationSchema);
