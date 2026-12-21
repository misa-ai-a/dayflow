/**
 * Screen time.
 *
 * The Android shell exposes one small read-only object to this page:
 * window.DayflowNative with available(), hasUsageAccess(), openUsageAccessSettings()
 * and dailyUsage(days). The browser build has none of that, so every call here
 * degrades to "no bridge" instead of throwing.
 *
 * Nothing is read until the user has granted Usage access in Android settings.
 * The OS only keeps a limited history window, so each day is snapshotted into
 * the local store (see toSnapshots) the first time the app sees it; otherwise
 * older days would quietly disappear.
 */

export const BRIDGE_NAME = 'DayflowNative';
export const SNAPSHOT_PREFIX = 'screentime-';
export const MAX_DAYS = 30;

/** The native object, or null in a browser, an old build, or if the shell hides it. */
export function bridge() {
  if (typeof window === 'undefined') return null;
  const api = window[BRIDGE_NAME];
  if (!api || typeof api.dailyUsage !== 'function') return null;
  return api;
}

export function bridgeAvailable() {
  const api = bridge();
  if (!api) return false;
  try {
    return typeof api.available === 'function' ? api.available() !== false : true;
  } catch (error) {
    console.warn('[DAYFLOW screentime] available() threw', error);
    return false;
  }
}

/** True only when Android has granted usage access to this app. */
export function hasAccess() {
  const api = bridge();
  if (!api || typeof api.hasUsageAccess !== 'function') return false;
  try {
    return api.hasUsageAccess() === true;
  } catch (error) {
    console.warn('[DAYFLOW screentime] hasUsageAccess() threw', error);
    return false;
  }
}

/** Send the user to Android's Usage access screen. Returns false if it could not open. */
export function openSettings() {
  const api = bridge();
  if (!api || typeof api.openUsageAccessSettings !== 'function') return false;
  try {
    return api.openUsageAccessSettings() === true;
  } catch (error) {
    console.warn('[DAYFLOW screentime] openUsageAccessSettings() threw', error);
    return false;
  }
}

/**
 * Ask the shell for the last `days` of usage.
 * Returns { ok, hasAccess, days: [{ date, totalMs, apps: [{ pkg, label, ms }] }] }.
 */
export function readDays(days = 7) {
  const wanted = Math.max(1, Math.min(MAX_DAYS, Math.round(Number(days) || 7)));
  const api = bridge();
  if (!api) {
    logDebug({ bridge: false, access: false, days: 0, totalMs: 0 });
    return { ok: false, hasAccess: false, days: [], reason: 'no-bridge' };
  }
  if (!hasAccess()) {
    logDebug({ bridge: true, access: false, days: 0, totalMs: 0 });
    return { ok: false, hasAccess: false, days: [], reason: 'no-access' };
  }
  try {
    const payload = JSON.parse(api.dailyUsage(wanted));
    const list = Array.isArray(payload.days) ? payload.days : [];
    const totalMs = list.reduce((sum, day) => sum + (Number(day.totalMs) || 0), 0);
    logDebug({ bridge: true, access: true, days: list.length, totalMs });
    return { ...payload, totalMs: Number(payload.totalMs) || totalMs, days: list };
  } catch (error) {
    console.warn('[DAYFLOW screentime] dailyUsage() failed', error);
    logDebug({ bridge: true, access: true, days: 0, totalMs: 0, error: String(error && error.message ? error.message : error) });
    return { ok: false, hasAccess: true, days: [], reason: 'bridge-error' };
  }
}

/** One console line that says whether the native path ran at all. */
export function logDebug(info) {
  const parts = [
    '[DAYFLOW screentime]',
    'bridge=' + (info.bridge ? 'yes' : 'no'),
    'access=' + (info.access ? 'yes' : 'no'),
    'days=' + info.days,
    'totalMin=' + Math.round((info.totalMs || 0) / 60000),
  ];
  if (info.error) parts.push('error=' + info.error);
  console.info(parts.join(' '));
}

export function snapshotId(date) {
  return SNAPSHOT_PREFIX + date;
}

/** Turn a bridge payload into store records, one per day. */
export function toSnapshots(payload) {
  if (!payload || !Array.isArray(payload.days)) return [];
  const at = new Date().toISOString();
  return payload.days
    .filter((day) => day && /^\d{4}-\d{2}-\d{2}$/.test(day.date || ''))
    .map((day) => ({
      id: snapshotId(day.date),
      date: day.date,
      totalMs: Number(day.totalMs) || 0,
      apps: Array.isArray(day.apps) ? day.apps.slice(0, 40) : [],
      source: 'android-usage-stats',
      at,
    }));
}

/**
 * A stored snapshot is replaced only when the new read is meaningfully larger.
 * Usage time only grows during a day, so a smaller number means a partial or
 * failed query, and overwriting a good day with it would lose data.
 */
export function shouldReplace(existing, next) {
  if (!next) return false;
  if (!existing) return true;
  if (!(existing.totalMs > 0)) return next.totalMs > 0;
  return next.totalMs > existing.totalMs + 60000;
}
