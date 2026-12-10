import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { EmailDelivery, EmailTask, User } from '../models/index.js';

const WORKER_ID = `email-${process.pid}-${randomUUID()}`;
const RETRY_DELAYS_MS = [30_000, 120_000, 600_000];
let timer;
let processing = false;

function nextOccurrence(date, scheduleType) {
  const next = new Date(date);
  if (scheduleType === 'daily') next.setUTCDate(next.getUTCDate() + 1);
  else if (scheduleType === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
  else if (scheduleType === 'monthly') {
    const day = next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(day, lastDay));
  }
  return next;
}

function idempotencyKey(taskId, occurrenceAt) {
  return `email-task/${taskId}/${occurrenceAt.getTime()}`;
}

async function sendWithResend({ recipient, subject, bodyHtml, bodyText, key }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': key
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [recipient], subject, html: bodyHtml, text: bodyText }),
      signal: controller.signal
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error('Email provider rejected the message');
      error.code = typeof payload?.name === 'string' ? payload.name.slice(0, 100) : `EMAIL_PROVIDER_${response.status}`;
      error.retryable = response.status === 429 || response.status >= 500;
      throw error;
    }
    return typeof payload.id === 'string' ? payload.id : '';
  } catch (error) {
    if (error.name === 'AbortError') {
      error.code = 'EMAIL_PROVIDER_TIMEOUT';
      error.retryable = true;
    } else if (!error.code) {
      error.code = 'EMAIL_PROVIDER_NETWORK';
      error.retryable = true;
    }
    throw error;
  } finally { clearTimeout(timeout); }
}

async function finishOccurrence(task, occurrenceAt, result, delivery) {
  const nextRunAt = task.scheduleType === 'once' ? null : nextOccurrence(occurrenceAt, task.scheduleType);
  const status = task.scheduleType === 'once' ? (result === 'sent' ? 'completed' : 'failed') : 'scheduled';
  await EmailDelivery.updateOne({ _id: delivery._id }, { $set: { status: result } });
  await EmailTask.updateOne({ _id: task._id }, {
    $set: {
      status,
      lastDeliveryStatus: result,
      lastErrorCode: result === 'failed' ? delivery.errorCode : '',
      lastSentAt: result === 'sent' ? new Date() : task.lastSentAt,
      nextRunAt,
      retryAt: null,
      attempts: 0,
      leaseUntil: null,
      workerId: null
    }
  });
}

async function deliver(task) {
  const occurrenceAt = task.nextRunAt;
  const key = idempotencyKey(task._id, occurrenceAt);
  const delivery = await EmailDelivery.findOneAndUpdate(
    { taskId: task._id, occurrenceAt },
    { $setOnInsert: { taskId: task._id, recipientUserId: task.recipientUserId, occurrenceAt, idempotencyKey: key, status: 'sending', attempts: 0 } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  if (delivery.status === 'sent' || delivery.status === 'skipped') {
    await finishOccurrence(task, occurrenceAt, delivery.status, delivery);
    return;
  }

  const user = await User.findOne({ _id: task.recipientUserId, role: 'user', status: 'active' }).select('email');
  if (!user) {
    delivery.status = 'skipped';
    delivery.errorCode = 'RECIPIENT_UNAVAILABLE';
    await delivery.save();
    await finishOccurrence(task, occurrenceAt, 'skipped', delivery);
    return;
  }

  const attempts = delivery.attempts + 1;
  delivery.status = 'sending';
  delivery.attempts = attempts;
  delivery.errorCode = '';
  await delivery.save();
  try {
    const providerEmailId = await sendWithResend({ recipient: user.email, subject: task.subject, bodyHtml: task.bodyHtml, bodyText: task.bodyText, key });
    delivery.status = 'sent';
    delivery.providerEmailId = providerEmailId;
    delivery.sentAt = new Date();
    await delivery.save();
    await finishOccurrence(task, occurrenceAt, 'sent', delivery);
  } catch (error) {
    delivery.status = 'failed';
    delivery.errorCode = String(error.code || 'EMAIL_SEND_FAILED').slice(0, 100);
    await delivery.save();
    const canRetry = error.retryable !== false && attempts < 3;
    if (canRetry) {
      await EmailTask.updateOne({ _id: task._id }, {
        $set: { lastDeliveryStatus: 'failed', lastErrorCode: delivery.errorCode, retryAt: new Date(Date.now() + RETRY_DELAYS_MS[attempts - 1]), leaseUntil: null, workerId: null },
        $inc: { attempts: 1 }
      });
    } else {
      task.attempts = attempts;
      await finishOccurrence(task, occurrenceAt, 'failed', delivery);
    }
    console.warn(JSON.stringify({ event: 'admin_email_delivery_failed', taskId: String(task._id), deliveryId: String(delivery._id), errorCode: delivery.errorCode, attempt: attempts }));
  }
}

async function processDueTasks() {
  if (processing || mongoose.connection.readyState !== 1 || !env.RESEND_API_KEY || !env.EMAIL_FROM) return;
  processing = true;
  try {
    for (let index = 0; index < 5; index += 1) {
      const now = new Date();
      const task = await EmailTask.findOneAndUpdate({
        status: 'scheduled',
        nextRunAt: { $ne: null },
        $and: [
          { $or: [{ retryAt: { $lte: now } }, { retryAt: null, nextRunAt: { $lte: now } }] },
          { $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] }
        ]
      }, { $set: { leaseUntil: new Date(now.getTime() + 60_000), workerId: WORKER_ID } }, { new: true, sort: { nextRunAt: 1 } });
      if (!task) break;
      try { await deliver(task); }
      catch (error) {
        console.error(JSON.stringify({ event: 'admin_email_worker_error', taskId: String(task._id), errorCode: error.code || 'EMAIL_WORKER_ERROR' }));
        await EmailTask.updateOne({ _id: task._id, workerId: WORKER_ID }, { $set: { leaseUntil: null, workerId: null, retryAt: new Date(Date.now() + 60_000) } });
      }
    }
  } finally { processing = false; }
}

export function startEmailTaskWorker() {
  if (timer) return;
  timer = setInterval(() => { void processDueTasks(); }, 5_000);
  timer.unref();
  void processDueTasks();
}

export function stopEmailTaskWorker() {
  if (timer) clearInterval(timer);
  timer = undefined;
}

export function getEmailTaskWorkerStatus() {
  return { running: Boolean(timer), processing };
}
