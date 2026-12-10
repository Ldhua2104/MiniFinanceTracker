import { Router } from 'express';
import { EmailDelivery, EmailProviderEvent } from '../models/index.js';
import { env } from '../config/env.js';
import { verifyResendWebhook } from '../services/resend-webhook.js';

export const webhooksRouter = Router();

const deliveryStatuses = new Map([
  ['email.sent', 'accepted'],
  ['email.delivery_delayed', 'delayed'],
  ['email.delivered', 'delivered'],
  ['email.bounced', 'bounced'],
  ['email.complained', 'complained'],
  ['email.suppressed', 'suppressed'],
  ['email.failed', 'failed']
]);

webhooksRouter.post('/resend', async (req, res, next) => {
  try {
    if (!env.RESEND_WEBHOOK_SECRET) return res.status(503).json({ error: { code: 'RESEND_WEBHOOK_NOT_CONFIGURED' } });
    const rawBody = Buffer.isBuffer(req.rawBody) ? req.rawBody : null;
    if (!rawBody || !verifyResendWebhook(rawBody, req.headers, env.RESEND_WEBHOOK_SECRET)) {
      return res.status(400).json({ error: { code: 'INVALID_WEBHOOK_SIGNATURE' } });
    }
    let event;
    try { event = JSON.parse(rawBody.toString('utf8')); }
    catch { return res.status(400).json({ error: { code: 'INVALID_WEBHOOK_PAYLOAD' } }); }

    const status = deliveryStatuses.get(event?.type);
    const providerEmailId = typeof event?.data?.email_id === 'string' ? event.data.email_id : '';
    const providerEventId = req.get('svix-id') || '';
    if (!status || !providerEmailId || !providerEventId) return res.json({ data: { received: true, ignored: true } });
    const delivery = await EmailDelivery.findOne({ providerEmailId }).select('_id');
    if (!delivery) return res.json({ data: { received: true, matched: false } });

    const occurredAt = new Date(event.created_at || Date.now());
    if (Number.isNaN(occurredAt.getTime())) return res.status(400).json({ error: { code: 'INVALID_WEBHOOK_TIMESTAMP' } });
    await EmailDelivery.updateOne(
      { _id: delivery._id, $or: [{ lastProviderEventAt: null }, { lastProviderEventAt: { $lte: occurredAt } }] },
      { $set: { status, lastProviderEventAt: occurredAt, lastProviderEventType: event.type } }
    );
    try {
      await EmailProviderEvent.create({ providerEventId, deliveryId: delivery._id, eventType: event.type, occurredAt });
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
    return res.json({ data: { received: true, matched: true } });
  } catch (error) { return next(error); }
});
