import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AdminAuditLog, EmailDelivery, EmailDraft, EmailTask, User, UserActivity, UserProfile } from '../models/index.js';
import { requireAdmin, requireUser } from '../middleware/auth.js';
import { requireCsrf } from '../middleware/csrf.js';
import { env } from '../config/env.js';
import { emailHtmlToText, sanitizeEmailHtml } from '../services/email-content.js';
import { getEmailTaskWorkerStatus } from '../services/email-task-worker.js';
import { formatLocalDateTime, isValidTimeZone, localDateTimeToUtc, parseLocalDateTime } from '../services/email-schedule.js';

export const adminRouter = Router();
const CHART_DAYS = 30;

function addUtcDays(date, amount) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + amount);
  return result;
}

function isoDay(date) {
  return date.toISOString().slice(0, 10);
}

function maskEmail(email) {
  const [localPart, domain] = String(email).split('@');
  if (!localPart || !domain) return '****';
  if (localPart.length === 1) return `****@${domain}`;
  return `${localPart[0]}****${localPart.length > 3 ? localPart.at(-1) : ''}@${domain}`;
}

function escapedRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

adminRouter.use(requireUser, requireAdmin);

adminRouter.get('/email-settings', (_req, res) => {
  res.json({ data: { configured: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM), webhookConfigured: Boolean(env.RESEND_WEBHOOK_SECRET), webhookPath: '/api/v1/webhooks/resend' }, meta: { requestId: _req.requestId } });
});

adminRouter.get('/email-recipients', async (req, res, next) => {
  try {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const filter = { role: 'user', status: 'active' };
    if (query) {
      const regex = new RegExp(escapedRegex(query), 'i');
      const matchingProfiles = await UserProfile.find({ username: regex }).select('userId').limit(100).lean();
      filter.$or = [{ email: regex }, { _id: { $in: matchingProfiles.map((profile) => profile.userId) } }];
    }
    const users = await User.find(filter).select('_id email').sort({ createdAt: -1, _id: -1 }).limit(50).lean();
    const profiles = await UserProfile.find({ userId: { $in: users.map((user) => user._id) } }).select('userId username').lean();
    const usernameById = new Map(profiles.map((profile) => [String(profile.userId), profile.username]));
    res.json({ data: users.map((user) => ({ id: String(user._id), username: usernameById.get(String(user._id)) || 'Default User', maskedEmail: maskEmail(user.email) })), meta: { requestId: req.requestId } });
  } catch (error) { next(error); }
});

adminRouter.get('/email-drafts', async (req, res, next) => {
  try {
    const drafts = await EmailDraft.find({ createdBy: req.user._id }).sort({ updatedAt: -1, _id: -1 }).limit(100).lean();
    const recipientIds = drafts.map((draft) => draft.recipientUserId).filter(Boolean);
    const [users, profiles] = await Promise.all([
      User.find({ _id: { $in: recipientIds }, role: 'user' }).select('_id email').lean(),
      UserProfile.find({ userId: { $in: recipientIds } }).select('userId username').lean()
    ]);
    const userById = new Map(users.map((user) => [String(user._id), user]));
    const nameById = new Map(profiles.map((profile) => [String(profile.userId), profile.username]));
    res.json({ data: drafts.map((draft) => {
      const recipientId = draft.recipientUserId ? String(draft.recipientUserId) : '';
      const user = userById.get(recipientId);
      return { id: String(draft._id), recipientUserId: recipientId, username: nameById.get(recipientId) || '', maskedEmail: user ? maskEmail(user.email) : '', subject: draft.subject, bodyHtml: draft.bodyHtml, updatedAt: draft.updatedAt };
    }), meta: { requestId: req.requestId } });
  } catch (error) { next(error); }
});

const emailDraftInput = z.object({
  recipientUserId: z.union([z.string().regex(/^[a-f\d]{24}$/i), z.literal('')]).optional().default(''),
  subject: z.string().trim().max(160).default(''),
  bodyHtml: z.string().max(20000).default('')
}).strict();

adminRouter.post('/email-drafts', requireCsrf, async (req, res, next) => {
  try {
    const input = emailDraftInput.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', fields: z.flattenError(input.error).fieldErrors }, meta: { requestId: req.requestId } });
    const recipientUserId = input.data.recipientUserId ? new mongoose.Types.ObjectId(input.data.recipientUserId) : null;
    if (recipientUserId && !await User.exists({ _id: recipientUserId, role: 'user' })) return res.status(404).json({ error: { code: 'RECIPIENT_NOT_FOUND' }, meta: { requestId: req.requestId } });
    const draft = await EmailDraft.create({ createdBy: req.user._id, recipientUserId, subject: input.data.subject, bodyHtml: sanitizeEmailHtml(input.data.bodyHtml) });
    res.status(201).json({ data: { id: String(draft._id), subject: draft.subject, updatedAt: draft.updatedAt }, meta: { requestId: req.requestId } });
  } catch (error) { next(error); }
});

adminRouter.patch('/email-drafts/:id', requireCsrf, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'EMAIL_DRAFT_NOT_FOUND' }, meta: { requestId: req.requestId } });
    const input = emailDraftInput.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', fields: z.flattenError(input.error).fieldErrors }, meta: { requestId: req.requestId } });
    const recipientUserId = input.data.recipientUserId ? new mongoose.Types.ObjectId(input.data.recipientUserId) : null;
    if (recipientUserId && !await User.exists({ _id: recipientUserId, role: 'user' })) return res.status(404).json({ error: { code: 'RECIPIENT_NOT_FOUND' }, meta: { requestId: req.requestId } });
    const draft = await EmailDraft.findOneAndUpdate({ _id: req.params.id, createdBy: req.user._id }, {
      $set: { recipientUserId, subject: input.data.subject, bodyHtml: sanitizeEmailHtml(input.data.bodyHtml) }
    }, { new: true, runValidators: true });
    if (!draft) return res.status(404).json({ error: { code: 'EMAIL_DRAFT_NOT_FOUND' }, meta: { requestId: req.requestId } });
    res.json({ data: { id: String(draft._id), subject: draft.subject, updatedAt: draft.updatedAt }, meta: { requestId: req.requestId } });
  } catch (error) { next(error); }
});

adminRouter.delete('/email-drafts/:id', requireCsrf, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'EMAIL_DRAFT_NOT_FOUND' }, meta: { requestId: req.requestId } });
    const result = await EmailDraft.deleteOne({ _id: req.params.id, createdBy: req.user._id });
    if (!result.deletedCount) return res.status(404).json({ error: { code: 'EMAIL_DRAFT_NOT_FOUND' }, meta: { requestId: req.requestId } });
    res.status(204).end();
  } catch (error) { next(error); }
});

adminRouter.get('/email-tasks', async (req, res, next) => {
  try {
    const tasks = await EmailTask.find().sort({ createdAt: -1, _id: -1 }).limit(100).lean();
    const users = await User.find({ _id: { $in: tasks.map((task) => task.recipientUserId) } }).select('_id email').lean();
    const emailByUserId = new Map(users.map((user) => [String(user._id), maskEmail(user.email)]));
    const data = tasks.map((task) => ({
      id: String(task._id), recipientUserId: String(task.recipientUserId), maskedEmail: emailByUserId.get(String(task.recipientUserId)) || '',
      subject: task.subject, bodyPreview: (task.bodyText || '').slice(0, 240), scheduleType: task.scheduleType, status: task.status,
      timeZone: task.timeZone || 'UTC', localTime: task.localTime || '', dayOfWeek: task.dayOfWeek, dayOfMonth: task.dayOfMonth, monthlyRule: task.monthlyRule || 'date',
      nextRunAt: task.nextRunAt, retryAt: task.retryAt, lastDeliveryStatus: task.lastDeliveryStatus,
      lastErrorCode: task.lastErrorCode, lastSentAt: task.lastSentAt, createdAt: task.createdAt
    }));
    res.json({ data, meta: { requestId: req.requestId } });
  } catch (error) { next(error); }
});

adminRouter.get('/email-deliveries', async (req, res, next) => {
  try {
    const deliveries = await EmailDelivery.find().sort({ createdAt: -1, _id: -1 }).limit(100).populate('taskId', 'subject').populate('recipientUserId', 'email').lean();
    res.json({
      data: deliveries.map((delivery) => ({
        id: String(delivery._id), subject: delivery.taskId?.subject || '', maskedEmail: delivery.recipientUserId?.email ? maskEmail(delivery.recipientUserId.email) : '',
        status: delivery.status, attempts: delivery.attempts, errorCode: delivery.errorCode, sentAt: delivery.sentAt,
        lastEventAt: delivery.lastProviderEventAt, lastEventType: delivery.lastProviderEventType, createdAt: delivery.createdAt
      })),
      meta: { requestId: req.requestId }
    });
  } catch (error) { next(error); }
});

adminRouter.post('/email-tasks', requireCsrf, async (req, res, next) => {
  try {
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return res.status(503).json({ error: { code: 'EMAIL_PROVIDER_NOT_CONFIGURED' }, meta: { requestId: req.requestId } });
    const input = z.object({
      recipientUserId: z.string().regex(/^[a-f\d]{24}$/i),
      subject: z.string().trim().min(1).max(160),
      bodyHtml: z.string().min(1).max(20000),
      scheduleType: z.enum(['once', 'daily', 'weekly', 'monthly']),
      scheduledLocalAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/),
      timeZone: z.string().min(1).max(64),
      monthlyRule: z.enum(['date', 'last-day']).optional().default('date')
    }).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR', fields: z.flattenError(input.error).fieldErrors }, meta: { requestId: req.requestId } });
    const recipient = await User.findOne({ _id: input.data.recipientUserId, role: 'user', status: 'active' }).select('_id email');
    if (!recipient) return res.status(404).json({ error: { code: 'RECIPIENT_NOT_FOUND' }, meta: { requestId: req.requestId } });
    if (!isValidTimeZone(input.data.timeZone)) return res.status(400).json({ error: { code: 'INVALID_TIME_ZONE' }, meta: { requestId: req.requestId } });
    let localParts = parseLocalDateTime(input.data.scheduledLocalAt);
    if (!localParts) return res.status(400).json({ error: { code: 'INVALID_EMAIL_SCHEDULE' }, meta: { requestId: req.requestId } });
    if (input.data.scheduleType === 'monthly' && input.data.monthlyRule === 'last-day') {
      localParts = { ...localParts, day: new Date(Date.UTC(localParts.year, localParts.month, 0)).getUTCDate() };
    }
    const scheduledLocalAt = formatLocalDateTime(localParts);
    let scheduledAt;
    try { scheduledAt = localDateTimeToUtc(scheduledLocalAt, input.data.timeZone); }
    catch { return res.status(400).json({ error: { code: 'INVALID_EMAIL_SCHEDULE' }, meta: { requestId: req.requestId } }); }
    if (scheduledAt.getTime() < Date.now() - 60_000) return res.status(400).json({ error: { code: 'SCHEDULED_TIME_IN_PAST' }, meta: { requestId: req.requestId } });
    const bodyHtml = sanitizeEmailHtml(input.data.bodyHtml);
    const bodyText = emailHtmlToText(bodyHtml);
    if (!bodyText) return res.status(400).json({ error: { code: 'EMAIL_BODY_REQUIRED' }, meta: { requestId: req.requestId } });
    const task = await EmailTask.create({
      createdBy: req.user._id, recipientUserId: recipient._id, subject: input.data.subject, bodyHtml, bodyText,
      scheduleType: input.data.scheduleType, timeZone: input.data.timeZone,
      localTime: input.data.scheduleType === 'once' ? '' : `${String(localParts.hour).padStart(2, '0')}:${String(localParts.minute).padStart(2, '0')}`,
      dayOfWeek: input.data.scheduleType === 'weekly' ? new Date(Date.UTC(localParts.year, localParts.month - 1, localParts.day)).getUTCDay() : null,
      dayOfMonth: input.data.scheduleType === 'monthly' && input.data.monthlyRule === 'date' ? localParts.day : null,
      monthlyRule: input.data.scheduleType === 'monthly' ? input.data.monthlyRule : 'date',
      status: 'scheduled', nextRunAt: scheduledAt
    });
    console.info(JSON.stringify({ event: 'admin_email_task_created', requestId: req.requestId, taskId: String(task._id), scheduleType: task.scheduleType }));
    res.status(201).json({ data: { id: String(task._id), maskedEmail: maskEmail(recipient.email), subject: task.subject, scheduleType: task.scheduleType, timeZone: task.timeZone, localTime: task.localTime, monthlyRule: task.monthlyRule, status: task.status, nextRunAt: task.nextRunAt }, meta: { requestId: req.requestId } });
  } catch (error) { next(error); }
});

adminRouter.patch('/email-tasks/:id/status', requireCsrf, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'EMAIL_TASK_NOT_FOUND' }, meta: { requestId: req.requestId } });
    const input = z.object({ status: z.enum(['paused', 'scheduled', 'cancelled']) }).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR' }, meta: { requestId: req.requestId } });
    const task = await EmailTask.findById(req.params.id);
    if (!task) return res.status(404).json({ error: { code: 'EMAIL_TASK_NOT_FOUND' }, meta: { requestId: req.requestId } });
    const previousStatus = task.status;
    const nextStatus = input.data.status;
    const allowed = nextStatus === 'paused' ? previousStatus === 'scheduled'
      : nextStatus === 'cancelled' ? ['scheduled', 'paused'].includes(previousStatus)
      : ['paused', 'failed'].includes(previousStatus);
    if (!allowed) return res.status(409).json({ error: { code: 'EMAIL_TASK_STATE_CONFLICT' }, meta: { requestId: req.requestId } });
    task.status = nextStatus;
    task.retryAt = null;
    task.leaseUntil = null;
    task.workerId = null;
    if (nextStatus === 'scheduled' && (!task.nextRunAt || previousStatus === 'failed')) task.nextRunAt = new Date();
    if (nextStatus === 'scheduled') {
      task.attempts = 0;
      task.lastDeliveryStatus = 'queued';
      task.lastErrorCode = '';
    }
    await task.save();
    res.json({ data: { id: String(task._id), status: task.status, nextRunAt: task.nextRunAt }, meta: { requestId: req.requestId } });
  } catch (error) { next(error); }
});

adminRouter.get('/overview', async (req, res, next) => {
  try {
    const today = new Date();
    const endDay = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const firstChartDay = addUtcDays(endDay, -(CHART_DAYS - 1));
    const todayKey = isoDay(endDay);
    const chartStartKey = isoDay(firstChartDay);
    const tomorrow = addUtcDays(endDay, 1);
    const deliveriesStart = firstChartDay;

    const [totalUsers, newUsers, dailyActivity, taskCounts, deliveryCounts] = await Promise.all([
      User.countDocuments({ role: 'user' }),
      User.aggregate([
        { $match: { role: 'user', createdAt: { $gte: firstChartDay, $lt: tomorrow } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: 'UTC' } }, count: { $sum: 1 } } }
      ]),
      UserActivity.aggregate([
        { $match: { date: { $gte: chartStartKey, $lte: todayKey } } },
        { $group: { _id: '$date', count: { $sum: 1 } } }
      ]),
      EmailTask.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      EmailDelivery.aggregate([
        { $match: { createdAt: { $gte: deliveriesStart, $lt: tomorrow } } },
        { $group: { _id: '$status', count: { $sum: 1 } } }
      ])
    ]);

    const registrationsByDate = new Map(newUsers.map((entry) => [entry._id, entry.count]));
    const activityByDate = new Map(dailyActivity.map((entry) => [entry._id, entry.count]));
    const tasksByStatus = Object.fromEntries(taskCounts.map((entry) => [entry._id, entry.count]));
    const deliveriesByStatus = Object.fromEntries(deliveryCounts.map((entry) => [entry._id, entry.count]));

    const registrations = [];
    const activeUsers = [];
    for (let offset = 0; offset < CHART_DAYS; offset += 1) {
      const date = addUtcDays(firstChartDay, offset);
      const key = isoDay(date);
      registrations.push({ date: key, count: registrationsByDate.get(key) || 0 });
      activeUsers.push({ date: key, count: activityByDate.get(key) || 0 });
    }

    res.json({
      data: {
        totalUsers,
        period: { startDate: chartStartKey, endDate: todayKey, days: CHART_DAYS },
        activeDefinition: { description: 'A member account that signed in or opened the authenticated application at least once on this UTC date' },
        registrations,
        activeUsers,
        email: {
          configured: Boolean(env.RESEND_API_KEY && env.EMAIL_FROM),
          webhookConfigured: Boolean(env.RESEND_WEBHOOK_SECRET),
          worker: getEmailTaskWorkerStatus(),
          tasks: tasksByStatus,
          deliveriesLast30Days: deliveriesByStatus
        },
        services: { database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' }
      },
      meta: { requestId: req.requestId }
    });
  } catch (error) { next(error); }
});

adminRouter.get('/users', async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 25));
    const status = ['active', 'disabled'].includes(req.query.status) ? req.query.status : 'all';
    const emailVerification = ['verified', 'unverified'].includes(req.query.emailVerification) ? req.query.emailVerification : 'all';
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const filter = { role: 'user', ...(status === 'all' ? {} : { status }) };
    if (emailVerification === 'verified') filter.emailVerifiedAt = { $ne: null };
    if (emailVerification === 'unverified') filter.emailVerifiedAt = null;
    if (query) {
      const regex = new RegExp(escapedRegex(query), 'i');
      const matchingProfiles = await UserProfile.find({ username: regex }).select('userId').limit(500).lean();
      const alternatives = [{ email: regex }, { _id: { $in: matchingProfiles.map((profile) => profile.userId) } }];
      if (/^[a-f\d]{1,24}$/i.test(query)) {
        alternatives.push(query.length === 24
          ? { _id: new mongoose.Types.ObjectId(query) }
          : { _id: { $gte: new mongoose.Types.ObjectId(`${query.padEnd(24, '0')}`), $lte: new mongoose.Types.ObjectId(`${query.padEnd(24, 'f')}`) } });
      }
      filter.$or = alternatives;
    }
    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter).select('_id email status emailVerifiedAt createdAt').sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean()
    ]);
    const profiles = await UserProfile.find({ userId: { $in: users.map((user) => user._id) } }).select('userId username').lean();
    const usernameById = new Map(profiles.map((profile) => [String(profile.userId), profile.username]));
    res.json({
      data: users.map((user) => ({
        id: String(user._id), username: usernameById.get(String(user._id)) || 'Default User',
        maskedEmail: maskEmail(user.email), status: user.status,
        emailVerified: Boolean(user.emailVerifiedAt), createdAt: user.createdAt
      })),
      meta: { requestId: req.requestId, pagination: { page, pageSize, total, pages: Math.ceil(total / pageSize) } }
    });
  } catch (error) { next(error); }
});

adminRouter.get('/users/audit-logs', async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(req.query.pageSize, 10) || 20));
    const [total, logs] = await Promise.all([
      AdminAuditLog.countDocuments(),
      AdminAuditLog.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean()
    ]);
    const profileIds = [...new Set(logs.flatMap((log) => [String(log.actorUserId), String(log.targetUserId)]))];
    const profiles = await UserProfile.find({ userId: { $in: profileIds } }).select('userId username').lean();
    const usernameById = new Map(profiles.map((profile) => [String(profile.userId), profile.username]));
    res.json({
      data: logs.map((log) => ({
        id: String(log._id), actorUserId: String(log.actorUserId), actorUsername: usernameById.get(String(log.actorUserId)) || 'Admin',
        targetUserId: String(log.targetUserId), targetUsername: usernameById.get(String(log.targetUserId)) || 'Unknown account',
        action: log.action, previousStatus: log.previousStatus, newStatus: log.newStatus, createdAt: log.createdAt
      })),
      meta: { requestId: req.requestId, pagination: { page, pageSize, total, pages: Math.ceil(total / pageSize) } }
    });
  } catch (error) { next(error); }
});

adminRouter.patch('/users/:id/status', requireCsrf, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: { code: 'USER_NOT_FOUND' }, meta: { requestId: req.requestId } });
    const parsed = z.object({ status: z.enum(['active', 'disabled']) }).strict().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: { code: 'VALIDATION_ERROR' }, meta: { requestId: req.requestId } });
    const target = await User.findOne({ _id: req.params.id, role: 'user' }).select('_id status');
    if (!target) return res.status(404).json({ error: { code: 'USER_NOT_FOUND' }, meta: { requestId: req.requestId } });
    if (target.status !== parsed.data.status) {
      const previousStatus = target.status;
      const user = await User.findOneAndUpdate(
        { _id: target._id, role: 'user', status: previousStatus },
        { $set: { status: parsed.data.status }, $inc: { sessionVersion: 1 } },
        { new: true, runValidators: true }
      ).select('_id status');
      if (!user) return res.status(409).json({ error: { code: 'USER_STATUS_CHANGED' }, meta: { requestId: req.requestId } });
      await AdminAuditLog.create({
        actorUserId: req.user._id, targetUserId: user._id, action: 'account_status_changed',
        previousStatus, newStatus: user.status, requestId: req.requestId || ''
      });
      console.info(JSON.stringify({ event: 'admin_user_status_changed', requestId: req.requestId, actorUserId: String(req.user._id), targetUserId: String(user._id), previousStatus, status: user.status }));
      return res.json({ data: { id: String(user._id), status: user.status }, meta: { requestId: req.requestId } });
    }
    const user = target;
    res.json({ data: { id: String(user._id), status: user.status }, meta: { requestId: req.requestId } });
  } catch (error) { next(error); }
});
