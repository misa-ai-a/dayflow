/**
 * In-app update.
 *
 * The Android shell exposes window.DayflowUpdate: currentVersionName(),
 * currentVersionCode(), canInstallPackages(), openInstallSettings(),
 * startCheck(sourceJson), downloadAndInstall(apkUrl). Results arrive
 * asynchronously through window.__dayflowUpdate(method, payload).
 *
 * In a browser none of that exists, so every call reports "no bridge" and the
 * Settings card says updates happen in the Android app.
 */

export const BRIDGE_NAME = 'DayflowUpdate';
export const DEFAULT_REPO = 'misa-ai-a/dayflow';

const listeners = new Set();
let installed = false;

function install() {
  if (installed || typeof window === 'undefined') return;
  window.__dayflowUpdate = (method, payload) => {
    for (const fn of listeners) {
      try {
        fn(String(method), payload || {});
      } catch (error) {
        console.warn('[DAYFLOW updates] listener failed', error);
      }
    }
  };
  installed = true;
}
install();

export function onUpdateEvent(handler) {
  install();
  listeners.add(handler);
  return () => listeners.delete(handler);
}

export function bridge() {
  if (typeof window === 'undefined') return null;
  const api = window[BRIDGE_NAME];
  return api && typeof api.startCheck === 'function' ? api : null;
}

export function available() {
  return bridge() != null;
}

export function currentVersion() {
  const api = bridge();
  if (!api) return { name: '', code: 0 };
  try {
    return { name: String(api.currentVersionName() || ''), code: Number(api.currentVersionCode()) || 0 };
  } catch (error) {
    console.warn('[DAYFLOW updates] version read failed', error);
    return { name: '', code: 0 };
  }
}

export function canInstall() {
  const api = bridge();
  if (!api) return false;
  try {
    return api.canInstallPackages() === true;
  } catch (error) {
    return false;
  }
}

export function openInstallSettings() {
  const api = bridge();
  if (!api) return false;
  try {
    return api.openInstallSettings() === true;
  } catch (error) {
    return false;
  }
}

export function requestCheck(source) {
  const api = bridge();
  if (!api) return false;
  try {
    api.startCheck(JSON.stringify(source || {}));
    return true;
  } catch (error) {
    console.warn('[DAYFLOW updates] startCheck threw', error);
    return false;
  }
}

export function cancelDownload() {
  const api = bridge();
  if (!api || typeof api.cancelDownload !== 'function') return false;
  try { api.cancelDownload(); return true; } catch (error) { return false; }
}

export function saveLocation() {
  const api = bridge();
  if (!api || typeof api.saveLocation !== 'function') return { mode: 'app', label: 'App storage', uri: '' };
  try { return JSON.parse(api.saveLocation()); } catch (error) { return { mode: 'app', label: 'App storage', uri: '' }; }
}

export function openFolderPicker() {
  const api = bridge();
  if (!api || typeof api.openFolderPicker !== 'function') return false;
  try { return api.openFolderPicker() === true; } catch (error) { return false; }
}

export function clearFolder() {
  const api = bridge();
  if (!api || typeof api.clearFolder !== 'function') return false;
  try { api.clearFolder(); return true; } catch (error) { return false; }
}

export function listDownloads() {
  const api = bridge();
  if (!api || typeof api.listDownloads !== 'function') return [];
  try {
    const parsed = JSON.parse(api.listDownloads());
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn('[DAYFLOW updates] listDownloads failed', error);
    return [];
  }
}

export function installDownload(id) {
  const api = bridge();
  if (!api || typeof api.installDownload !== 'function') return false;
  try { api.installDownload(String(id || '')); return true; } catch (error) { return false; }
}

export function deleteDownload(id) {
  const api = bridge();
  if (!api || typeof api.deleteDownload !== 'function') return false;
  try { api.deleteDownload(String(id || '')); return true; } catch (error) { return false; }
}

export function formatDate(ms) {
  const value = Number(ms) || 0;
  if (!value) return '';
  try {
    return new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch (error) {
    return new Date(value).toISOString().slice(0, 10);
  }
}

export function requestInstall(apkUrl) {
  const api = bridge();
  if (!api) return false;
  try {
    api.downloadAndInstall(String(apkUrl || ''));
    return true;
  } catch (error) {
    console.warn('[DAYFLOW updates] downloadAndInstall threw', error);
    return false;
  }
}

/** "v1.5.3-build8" or "1.5.3" -> [1, 5, 3] */
export function parseVersion(text) {
  const match = String(text || '').match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return null;
  return [Number(match[1]) || 0, Number(match[2]) || 0, Number(match[3]) || 0];
}

/** -1, 0 or 1; null when either side has no version in it. */
export function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return null;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] > b[i]) return 1;
    if (a[i] < b[i]) return -1;
  }
  return 0;
}

export function isNewer(candidate, current) {
  const result = compareVersions(candidate, current);
  return result === 1;
}

/** The update source, as stored in preferences. */
export function sourceFrom(prefs) {
  const updates = (prefs && prefs.updates) || {};
  return {
    repo: String(updates.repo || DEFAULT_REPO).trim() || DEFAULT_REPO,
    apkUrl: String(updates.apkUrl || '').trim(),
    includePrerelease: updates.includePrerelease !== false,
  };
}

export function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return value + ' B';
  if (value < 1024 * 1024) return Math.round(value / 1024) + ' KB';
  return (value / (1024 * 1024)).toFixed(1) + ' MB';
}
