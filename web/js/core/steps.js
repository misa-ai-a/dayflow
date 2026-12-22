/**
 * Steps bridge. The phone counts; the page reads and shows. Contract:
 * docs/STEPS-BRIDGE.md.
 *
 *   window.PlanoraSteps = {
 *     permissionState() -> { permission: granted|prompt|unavailable, hasSensor, source, platform, watching },
 *     requestPermission(), todaySteps() -> { date, steps, source, watching },
 *     stepsFor('YYYY-MM-DD') -> number, startWatching(), stopWatching(),
 *     setManualSteps(n)
 *   }
 *   window.__planoraSteps(method, payload)  - permission | steps | watching | error
 *
 * No bridge (browser) means no step data at all. Nothing is faked.
 */
import { t } from './i18n.js';

/**
 * The native side answers with JSON strings (a JavascriptInterface cannot
 * return an object), so every read goes through this before it is used.
 * A browser stub that returns an object is passed through unchanged.
 */
function readJson(value) {
  if (value == null) return null;
  if (typeof value === 'object') return value;
  try { return JSON.parse(String(value)); } catch (error) { return null; }
}

export function stepsBridge() {
  const bridge = typeof window !== 'undefined' ? window.PlanoraSteps : null;
  return bridge && typeof bridge.todaySteps === 'function' ? bridge : null;
}

export function stepsState() {
  const bridge = stepsBridge();
  if (!bridge) return { available: false, permission: 'unavailable', hasSensor: false, source: 'none', watching: false, platform: 'web' };
  try {
    const state = readJson(bridge.permissionState()) || {};
    return {
      available: true,
      permission: state.permission || 'prompt',
      hasSensor: state.hasSensor !== false,
      source: state.source || 'sensor',
      watching: state.watching === true,
      // False once Android will no longer show the dialog: the page then has to
      // send the person to the phone's settings instead of a dead button.
      canAsk: state.canAsk !== false,
      denied: state.denied === true,
      platform: state.platform || 'android',
    };
  } catch (error) {
    return { available: false, permission: 'unavailable', hasSensor: false, source: 'none', watching: false, platform: 'android' };
  }
}

/** Today's count, or null when this device cannot know it. */
export function todaySteps() {
  const bridge = stepsBridge();
  if (!bridge) return null;
  try {
    const reading = readJson(bridge.todaySteps());
    if (!reading || !Number.isFinite(Number(reading.steps))) return null;
    return { date: reading.date, steps: Number(reading.steps), source: reading.source || 'sensor', watching: reading.watching === true };
  } catch (error) {
    return null;
  }
}

export function stepsFor(date) {
  const bridge = stepsBridge();
  if (!bridge || typeof bridge.stepsFor !== 'function') return null;
  try {
    const raw = readJson(bridge.stepsFor(date));
    const value = Number(raw && typeof raw === 'object' ? raw.steps : raw);
    return Number.isFinite(value) ? value : null;
  } catch (error) {
    return null;
  }
}

/** The Settings switch. On means all-day counting with the app closed. */
export function setWatching(on) {
  const bridge = stepsBridge();
  if (!bridge) return false;
  try {
    if (on && typeof bridge.startWatching === 'function') bridge.startWatching();
    if (!on && typeof bridge.stopWatching === 'function') bridge.stopWatching();
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * What the phone says about why steps are not counting. Plain facts, no guess:
 * declared in the manifest, runtime state, the sensor, the last bridge error,
 * and whether the permission callback ever came back in this session.
 */
export function stepsDebug() {
  const bridge = stepsBridge();
  if (!bridge || typeof bridge.stepsDebug !== 'function') return null;
  try {
    return readJson(bridge.stepsDebug());
  } catch (error) {
    return null;
  }
}

/**
 * What the phone's own sensor reports, for the sensor-check sheet: the sensor by
 * name and vendor, the raw counter, the baseline, the permission and the steps
 * derived from them. Null when the build has no bridge.
 */
export function sensorCheck() {
  const bridge = stepsBridge();
  if (!bridge || typeof bridge.sensorCheck !== 'function') return null;
  try {
    return readJson(bridge.sensorCheck());
  } catch (error) {
    return null;
  }
}

/** The phone's own app settings page, for a permission that cannot be asked again. */
export function openAppSettings() {
  const bridge = stepsBridge();
  if (!bridge || typeof bridge.openAppSettings !== 'function') return false;
  try { return bridge.openAppSettings() === true; } catch (error) { return false; }
}

export function requestStepsPermission() {
  const bridge = stepsBridge();
  if (!bridge || typeof bridge.requestPermission !== 'function') return false;
  try { bridge.requestPermission(); return true; } catch (error) { return false; }
}

/** Only phones with no counter at all should ever call this. */
export function setManualSteps(count) {
  const bridge = stepsBridge();
  if (!bridge || typeof bridge.setManualSteps !== 'function') return false;
  try { bridge.setManualSteps(Math.max(0, Math.round(Number(count) || 0))); return true; } catch (error) { return false; }
}

/**
 * The words the background notification shows, in the app's language. Native
 * holds no copy of its own, so this is called at boot and on a language change.
 */
export function pushStepNotificationText(locale = 'en') {
  const bridge = stepsBridge();
  if (!bridge || typeof bridge.setNotificationText !== 'function') return false;
  try {
    bridge.setNotificationText(JSON.stringify({
      title: t(locale, 'notify.title'),
      body: t(locale, 'notify.steps'),
      idle: t(locale, 'notify.stepsIdle'),
    }));
    return true;
  } catch (error) {
    return false;
  }
}

/** Wire the native event channel once; returns an unsubscribe function. */
export function onStepsEvent(handler) {
  if (typeof window === 'undefined') return () => {};
  const previous = window.__planoraSteps;
  window.__planoraSteps = (method, payload) => {
    if (typeof previous === 'function') { try { previous(method, payload); } catch (error) { /* keep ours alive */ } }
    try { handler(method, payload); } catch (error) { /* a bad listener must not break the bridge */ }
  };
  return () => { window.__planoraSteps = previous; };
}
