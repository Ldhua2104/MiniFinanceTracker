import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_CLOCK_SKEW_SECONDS = 5 * 60;

export function verifyResendWebhook(rawBody, headers, secret) {
  const eventId = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  const signatures = headers['svix-signature'];
  if (!Buffer.isBuffer(rawBody) || typeof eventId !== 'string' || typeof timestamp !== 'string' || typeof signatures !== 'string') return false;
  const timestampSeconds = Number(timestamp);
  if (!Number.isInteger(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > MAX_CLOCK_SKEW_SECONDS) return false;

  const encodedSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const key = Buffer.from(encodedSecret, 'base64');
  if (!key.length) return false;
  const signedContent = Buffer.concat([Buffer.from(`${eventId}.${timestamp}.`), rawBody]);
  const expected = createHmac('sha256', key).update(signedContent).digest();
  return signatures.split(' ').some((part) => {
    const [version, encodedSignature] = part.split(',', 2);
    if (version !== 'v1' || !encodedSignature) return false;
    const supplied = Buffer.from(encodedSignature, 'base64');
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  });
}
