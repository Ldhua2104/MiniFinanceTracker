const LOCAL_DATE_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || timeZone.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone }).format(0); return true; }
  catch { return false; }
}

export function parseLocalDateTime(value) {
  const match = LOCAL_DATE_TIME_PATTERN.exec(value || '');
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText] = match;
  const parts = { year: Number(yearText), month: Number(monthText), day: Number(dayText), hour: Number(hourText), minute: Number(minuteText) };
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (date.getUTCFullYear() !== parts.year || date.getUTCMonth() + 1 !== parts.month || date.getUTCDate() !== parts.day) return null;
  return parts;
}

export function formatLocalDateTime(parts) {
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}T${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

function zonedParts(timestamp, timeZone) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date(timestamp)).filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]));
  return { year: values.year, month: values.month, day: values.day, hour: values.hour, minute: values.minute, second: values.second };
}

function localEpoch(parts) {
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second || 0);
}

function sameMinute(left, right) {
  return left.year === right.year && left.month === right.month && left.day === right.day && left.hour === right.hour && left.minute === right.minute;
}

function getOffset(timestamp, timeZone) {
  const roundedTimestamp = Math.floor(timestamp / 60_000) * 60_000;
  return localEpoch(zonedParts(roundedTimestamp, timeZone)) - roundedTimestamp;
}

// Resolve a wall-clock time to UTC. If a DST fold creates two matching instants,
// choose the earlier one. If a DST gap removes the time, move forward to the
// first representable local time after the gap.
export function localDateTimeToUtc(value, timeZone) {
  const local = parseLocalDateTime(value);
  if (!local || !isValidTimeZone(timeZone)) throw new Error('INVALID_EMAIL_SCHEDULE');
  const target = { ...local, second: 0 };
  const targetEpoch = localEpoch(target);
  const offsets = new Set();
  for (let hours = -48; hours <= 48; hours += 3) offsets.add(getOffset(targetEpoch + hours * 3_600_000, timeZone));
  const candidates = [...offsets].map((offset) => targetEpoch - offset);
  const exact = candidates.filter((candidate) => sameMinute(zonedParts(candidate, timeZone), target)).sort((a, b) => a - b);
  if (exact.length) return new Date(exact[0]);
  const afterGap = candidates.map((candidate) => ({ candidate, represented: localEpoch(zonedParts(candidate, timeZone)) }))
    .filter((entry) => entry.represented > targetEpoch).sort((a, b) => a.represented - b.represented || a.candidate - b.candidate)[0];
  if (afterGap) return new Date(afterGap.candidate);
  throw new Error('INVALID_EMAIL_SCHEDULE');
}

export function getNextEmailOccurrence(occurrenceAt, task) {
  const timeZone = task.timeZone || 'UTC';
  if (!task.localTime || !isValidTimeZone(timeZone)) {
    const next = new Date(occurrenceAt);
    if (task.scheduleType === 'daily') next.setUTCDate(next.getUTCDate() + 1);
    else if (task.scheduleType === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
    else if (task.scheduleType === 'monthly') {
      const day = next.getUTCDate();
      next.setUTCDate(1);
      next.setUTCMonth(next.getUTCMonth() + 1);
      next.setUTCDate(Math.min(day, new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()));
    }
    return next;
  }

  const local = zonedParts(occurrenceAt, timeZone);
  const date = new Date(Date.UTC(local.year, local.month - 1, local.day));
  if (task.scheduleType === 'daily') date.setUTCDate(date.getUTCDate() + 1);
  else if (task.scheduleType === 'weekly') date.setUTCDate(date.getUTCDate() + 7);
  else if (task.scheduleType === 'monthly') {
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + 1);
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    const day = task.monthlyRule === 'last-day' ? lastDay : Math.min(task.dayOfMonth || local.day, lastDay);
    date.setUTCDate(day);
  }
  const [hour, minute] = task.localTime.split(':').map(Number);
  return localDateTimeToUtc(formatLocalDateTime({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), hour, minute }), timeZone);
}
