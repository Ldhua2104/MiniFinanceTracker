import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { Transaction, User, UserProfile } from '../models/index.js';
import { sendEmailWithResend } from './email-task-worker.js';

const RETRY_DELAYS_MS = [5 * 60_000, 30 * 60_000];
let timer;
let processing = false;

function localParts(timestamp, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(timestamp).filter(({ type }) => type !== 'literal').map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

function reminderContent(language, appOrigin) {
  const link = appOrigin ? `<p><a href="${appOrigin}">${language === 'zh' ? '打开 Mint Finance' : 'Open Mint Finance'}</a></p>` : '';
  if (language === 'zh') return {
    subject: 'Mint Finance 记账提醒',
    text: `已经有一段时间没有新增收支记录了。你可以在方便时记录最近的收支。${appOrigin ? `\n${appOrigin}` : ''}`,
    html: `<p>已经有一段时间没有新增收支记录了。你可以在方便时记录最近的收支。</p>${link}`
  };
  return {
    subject: 'A reminder from Mint Finance',
    text: 'It has been a while since you added a transaction. When convenient, you can record your recent activity.' + (appOrigin ? `\n${appOrigin}` : ''),
    html: `<p>It has been a while since you added a transaction. When convenient, you can record your recent activity.</p>${link}`
  };
}

async function processProfile(candidate, now) {
  const user = await User.findOne({ _id: candidate.userId, role: 'user', status: 'active' }).select('email createdAt').lean();
  if (!user?.email) return;

  let timeZone = candidate.timezone || 'UTC';
  let current;
  try { current = localParts(now, timeZone); }
  catch { timeZone = 'UTC'; current = localParts(now, timeZone); }
  if (current.time < (candidate.emailReminderTime || '18:00') || candidate.emailReminderLastLocalDate === current.date) return;

  const latestTransaction = await Transaction.findOne({ userId: candidate.userId }).sort({ createdAt: -1 }).select('createdAt').lean();
  const baseline = [user.createdAt, latestTransaction?.createdAt, candidate.emailReminderLastSentAt]
    .filter(Boolean).reduce((latest, value) => new Date(value) > latest ? new Date(value) : latest, new Date(0));
  const intervalDays = candidate.emailReminderIntervalDays || 7;
  if (now.getTime() - baseline.getTime() < intervalDays * 86_400_000) return;

  const claimed = await UserProfile.findOneAndUpdate({
    _id: candidate._id,
    emailAlertsEnabled: true,
    emailReminderLastLocalDate: { $ne: current.date },
    $or: [{ emailReminderRetryAt: null }, { emailReminderRetryAt: { $lte: now } }]
  }, {
    $set: { emailReminderRetryAt: new Date(now.getTime() + 60_000) },
    $inc: { emailReminderAttempts: 1 }
  }, { new: true }).lean();
  if (!claimed) return;

  const attempt = claimed.emailReminderAttempts || 1;
  const language = candidate.interfaceLanguage === 'zh' ? 'zh' : 'en';
  const content = reminderContent(language, env.APP_ORIGIN);
  try {
    await sendEmailWithResend({
      recipient: user.email,
      subject: content.subject,
      bodyHtml: content.html,
      bodyText: content.text,
      key: `inactivity-reminder/${candidate.userId}/${current.date}`
    });
    await UserProfile.updateOne({ _id: candidate._id }, {
      $set: { emailReminderLastSentAt: now, emailReminderLastLocalDate: current.date, emailReminderRetryAt: null, emailReminderAttempts: 0 }
    });
    console.info(JSON.stringify({ event: 'user_email_reminder_accepted', userId: String(candidate.userId), localDate: current.date }));
  } catch (error) {
    const exhausted = error.retryable === false || attempt >= 3;
    await UserProfile.updateOne({ _id: candidate._id }, exhausted
      ? { $set: { emailReminderLastLocalDate: current.date, emailReminderRetryAt: null, emailReminderAttempts: 0 } }
      : { $set: { emailReminderRetryAt: new Date(now.getTime() + RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)]) } });
    console.warn(JSON.stringify({ event: 'user_email_reminder_failed', userId: String(candidate.userId), localDate: current.date, errorCode: error.code || 'EMAIL_SEND_FAILED', attempt }));
  }
}

async function processDueReminders() {
  if (processing || mongoose.connection.readyState !== 1 || !env.RESEND_API_KEY || !env.EMAIL_FROM) return;
  processing = true;
  try {
    const candidates = await UserProfile.find({ emailAlertsEnabled: true }).lean();
    const now = new Date();
    for (const candidate of candidates) {
      try { await processProfile(candidate, now); }
      catch (error) { console.warn(JSON.stringify({ event: 'user_email_reminder_worker_error', userId: String(candidate.userId), errorCode: error.code || 'EMAIL_REMINDER_WORKER_ERROR' })); }
    }
  } finally { processing = false; }
}

export function startEmailReminderWorker() {
  if (timer) return;
  timer = setInterval(() => { void processDueReminders(); }, 60_000);
  timer.unref();
  void processDueReminders();
}

export function stopEmailReminderWorker() {
  if (timer) clearInterval(timer);
  timer = undefined;
}
