/**
 * Wall-clock time helpers. All schedule math is in integer minutes from the
 * start of the local day. A block that crosses midnight simply ends past 1440
 * (e.g. 22:00 -> 06:00 is [1320, 1800]); the renderer splits it for display.
 * No module here reads the system clock; callers inject it.
 */

export const MINUTES_PER_DAY = 1440;

const CLOCK_RE = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

/** "07:00" -> 420. Throws on anything else. */
export function parseClock(value) {
  if (typeof value !== 'string' || !CLOCK_RE.test(value)) {
    throw new Error('Use HH:MM (00:00-23:59), got ' + JSON.stringify(value));
  }
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

/** 420 -> "07:00". Values past midnight wrap for display. */
export function formatClock(minutes) {
  if (!Number.isFinite(minutes)) throw new Error('formatClock needs a finite number');
  const m = ((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}

export function isClock(value) {
  return typeof value === 'string' && CLOCK_RE.test(value);
}

/** Absolute minutes -> "07:00" or "07:00 (+1)" when the block crossed midnight. */
export function formatClockWithDay(minutes) {
  const day = Math.floor(minutes / MINUTES_PER_DAY);
  const base = formatClock(minutes);
  return day > 0 ? base + ' (+' + day + ')' : base;
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Local calendar key YYYY-MM-DD for a Date. */
export function dayKey(date = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new Error('dayKey needs a valid Date');
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
}

export function isDayKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const probe = new Date(y, m - 1, d);
  return probe.getFullYear() === y && probe.getMonth() === m - 1 && probe.getDate() === d;
}

export function fromDayKey(key) {
  if (!isDayKey(key)) throw new Error('Invalid date key: ' + JSON.stringify(key));
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key, delta) {
  const d = fromDayKey(key);
  d.setDate(d.getDate() + delta);
  return dayKey(d);
}

/**
 * Which day a plan builder should fill, and whether that is tomorrow.
 * Late in the evening there is nothing left to schedule today, so the honest
 * target is tomorrow: same rule everywhere the builder opens.
 */
export function planTarget(today, wake, bed, nowMinutes) {
  const bedMinutes = parseClock(bed || '22:00');
  const now = Number(nowMinutes) || 0;
  // Within two hours of bedtime there is no usable evening left to plan.
  const late = now >= bedMinutes - 120;
  return { date: late ? addDays(today, 1) : today, late, wake: wake || '07:00' };
}

/** Whole days from a to b (b - a). Both are local date keys. */
export function daysBetween(a, b) {
  const ms = fromDayKey(b).getTime() - fromDayKey(a).getTime();
  return Math.round(ms / 86400000);
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(key) {
  return fromDayKey(key).getDay();
}

/** Minutes since local midnight for a Date. */
export function minutesOfDay(date) {
  return date.getHours() * 60 + date.getMinutes();
}

/** Half-open interval helpers: [start, end). */
export function duration(interval) {
  return interval.end - interval.start;
}

export function overlaps(a, b) {
  return a.start < b.end && b.start < a.end;
}

export function overlapMinutes(a, b) {
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  return Math.max(0, end - start);
}

export function contains(outer, inner) {
  return outer.start <= inner.start && inner.end <= outer.end;
}

export function sortByStart(list) {
  return list.slice().sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Split a possibly cross-midnight block into display segments, one per local day. */
export function splitAtMidnight(start, end) {
  if (end <= start) return [];
  const out = [];
  let cursor = start;
  while (cursor < end) {
    const boundary = (Math.floor(cursor / MINUTES_PER_DAY) + 1) * MINUTES_PER_DAY;
    const segmentEnd = Math.min(end, boundary);
    out.push({ start: cursor, end: segmentEnd, dayOffset: Math.floor(cursor / MINUTES_PER_DAY) });
    cursor = segmentEnd;
  }
  return out;
}

/** "7h 30m" style label; never used for parsing. */
/** Hours for anything a person sets as a daily amount: "9 hrs", "1.5 hrs". */
export function hoursText(minutes, locale) {
  const hours = Math.max(0, Number(minutes) || 0) / 60;
  const rounded = Math.round(hours * 2) / 2;
  const value = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return value + (locale === 'hi-Latn' ? ' ghante' : ' hrs');
}

export function humanDuration(minutes) {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h && m) return h + 'h ' + m + 'm';
  if (h) return h + 'h';
  return m + 'm';
}

/** Subtract busy intervals from a free interval list. Inputs are half-open. */
export function subtractIntervals(free, busy) {
  let result = free.map((i) => ({ start: i.start, end: i.end }));
  for (const b of sortByStart(busy)) {
    const next = [];
    for (const f of result) {
      if (!overlaps(f, b)) {
        next.push(f);
        continue;
      }
      if (b.start > f.start) next.push({ start: f.start, end: Math.min(b.start, f.end) });
      if (b.end < f.end) next.push({ start: Math.max(b.end, f.start), end: f.end });
    }
    result = next;
  }
  return result.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
}

export function mergeIntervals(list) {
  const sorted = sortByStart(list).filter((i) => i.end > i.start);
  const out = [];
  for (const item of sorted) {
    const last = out[out.length - 1];
    if (last && item.start <= last.end) last.end = Math.max(last.end, item.end);
    else out.push({ start: item.start, end: item.end });
  }
  return out;
}

/**
 * Dates read dd/mm/yyyy in both languages, with the weekday said in the
 * reader's own words. A month name in English is not a proper noun.
 */
export function dateLong(key, T) {
  const d = new Date(key + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return key;
  const dowKey = 'dow.' + (d.getDay() === 0 ? 7 : d.getDay());
  const name = T ? T(dowKey) : '';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return (name && name !== dowKey ? name + ', ' : '') + day + '/' + month + '/' + d.getFullYear();
}

export function dateShort(key) {
  const d = new Date(key + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return key;
  return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
}

export function dateRange(fromKey, toKey) {
  return dateShort(fromKey) + ' – ' + dateShort(toKey);
}
