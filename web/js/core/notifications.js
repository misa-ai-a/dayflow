/**
 * Local reminders.
 *
 * A WebView has no Notification API, so the Android shell schedules real
 * notifications with AlarmManager. This module turns the app's reminder
 * preferences into the config the shell understands, and reports what the
 * shell says back.
 *
 * In a browser there is no bridge: the Settings section says reminders only
 * fire in the Android app, and nothing pretends otherwise.
 */

export const BRIDGE_NAME = 'DayflowNotify';

const listeners = new Set();
let installed = false;

function install() {
  if (installed || typeof window === 'undefined') return;
  window.__dayflowNotify = (method, payload) => {
    for (const fn of listeners) {
      try { fn(String(method), payload || {}); } catch (error) { console.warn('[DAYFLOW notify] listener failed', error); }
    }
  };
  installed = true;
}
install();

export function onNotifyEvent(handler) {
  install();
  listeners.add(handler);
  return () => listeners.delete(handler);
}

export function bridge() {
  if (typeof window === 'undefined') return null;
  const api = window[BRIDGE_NAME];
  return api && typeof api.schedule === 'function' ? api : null;
}

export function available() {
  return bridge() != null;
}

export function state() {
  const api = bridge();
  if (!api || typeof api.state !== 'function') return { permission: 'unavailable', enabled: false, scheduled: 0, platform: 0 };
  try {
    return JSON.parse(api.state());
  } catch (error) {
    console.warn('[DAYFLOW notify] state failed', error);
    return { permission: 'unknown', enabled: false, scheduled: 0, platform: 0 };
  }
}

export function requestPermission() {
  const api = bridge();
  if (!api || typeof api.requestPermission !== 'function') return false;
  try { api.requestPermission(); return true; } catch (error) { return false; }
}

export function cancelAll() {
  const api = bridge();
  if (!api || typeof api.cancelAll !== 'function') return false;
  try { api.cancelAll(); return true; } catch (error) { return false; }
}

/** "21:30" minus an hour, clamped to a valid time. */
export function hourBefore(at, fallback) {
  const match = String(at || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  let hour = Number(match[1]) - 1;
  if (hour < 0) hour = 23;
  return String(hour).padStart(2, '0') + ':' + match[2];
}

/**
 * Reminder config for the shell, derived from preferences and the profile.
 * Three reminders, which are the three the app actually knows about.
 */
export function buildConfig(prefs, profile) {
  const reminders = (prefs && prefs.reminders) || {};
  const categories = reminders.categories || {};
  const checkinAt = reminders.checkinAt || (profile && profile.wake) || '07:30';
  const eveningAt = reminders.eveningAt || hourBefore(profile && profile.bed, '21:00');
  const habitAt = reminders.habitAt || '20:00';
  const list = [];
  if (categories.checkin !== false) list.push({ id: 'checkin', label: 'Daily check-in', at: checkinAt, route: 'home' });
  if (categories.evening !== false) list.push({ id: 'evening', label: 'Evening check-in', at: eveningAt, route: 'journal' });
  if (categories.habit === true) list.push({ id: 'habit', label: 'Habit reminder', at: habitAt, route: 'habits' });
  return {
    enabled: reminders.enabled === true,
    quietFrom: reminders.quietFrom || '22:00',
    quietTo: reminders.quietTo || '07:00',
    reminders: list,
  };
}

/** Build the config from preferences and push it to the shell. */
export function sync(prefs, profile) {
  return apply(buildConfig(prefs, profile));
}

export function apply(config) {
  const api = bridge();
  if (!api) return false;
  try {
    api.schedule(JSON.stringify(config || {}));
    return true;
  } catch (error) {
    console.warn('[DAYFLOW notify] schedule failed', error);
    return false;
  }
}
