/**
 * Settings > Updates.
 *
 * Installed version, what the feed says, one button to check, one to update,
 * where downloads are saved, and the list of APKs already downloaded.
 *
 * Every failure ends in a sentence rather than an exception: no network, rate
 * limit, 404 (private or empty feed), a release without an APK, a lost folder
 * permission, and an APK that turns out not to be newer than what is installed.
 *
 * The APK's own manifest is the truth. The tag only decides whether to bother
 * downloading; the shell refuses to install anything that is not a newer
 * version of this same package.
 */
import { h, clear } from './dom.js';
import { Surface, Button, TextField, EmptyState } from './components.js';
import {
  available, currentVersion, canInstall, openInstallSettings,
  requestCheck, requestInstall, cancelDownload, onUpdateEvent,
  isNewer, sourceFrom, formatBytes, formatDate, DEFAULT_REPO,
  saveLocation, openFolderPicker, clearFolder, listDownloads, installDownload, deleteDownload,
} from '../core/updates.js';

const view = {
  phase: 'idle', // idle | checking | downloading | ready | error | needs-permission | cancelled
  latest: null,
  message: '',
  progress: null,
  location: null,
};

let subscribed = false;
let redraw = null;

function subscribe(app) {
  if (subscribed) return;
  subscribed = true;
  onUpdateEvent((method, payload) => {
    if (method === 'check') {
      view.latest = payload;
      const installed = currentVersion();
      if (payload.version && isNewer(payload.version, installed.name)) {
        view.phase = 'ready';
        view.message = 'Version ' + payload.version + ' is available' + (payload.prerelease ? ' (pre-release)' : '') + '.';
      } else {
        view.phase = 'idle';
        view.message = payload.version
          ? 'You are on the latest version (' + payload.version + ').'
          : 'The feed did not report a version.';
      }
    } else if (method === 'progress') {
      view.phase = 'downloading';
      const total = Number(payload.total) || 0;
      view.progress = total > 0 ? Math.min(1, Number(payload.received) / total) : null;
      view.message = 'Downloading ' + formatBytes(payload.received) + (total > 0 ? ' of ' + formatBytes(total) : '') + '…';
    } else if (method === 'ready') {
      view.phase = 'idle';
      view.progress = null;
      view.message = 'Saved ' + payload.fileName + ' (' + formatBytes(payload.bytes) + ') to ' +
        (payload.location === 'folder' ? 'your folder' : 'app storage') + '.';
    } else if (method === 'downloaded') {
      view.phase = 'downloading';
      view.message = 'Downloaded. Opening the installer…';
    } else if (method === 'installing') {
      view.phase = 'idle';
      view.progress = null;
      view.message = 'Installer opened for ' + payload.versionName + '. Confirm the install there.';
    } else if (method === 'cancelling') {
      view.message = payload.message || 'Cancelling…';
    } else if (method === 'cancelled') {
      view.phase = 'cancelled';
      view.progress = null;
      view.message = payload.message || 'Download cancelled.';
    } else if (method === 'needsPermission') {
      view.phase = 'needs-permission';
      view.message = payload.message || 'Allow installs from DAYFLOW, then try again.';
    } else if (method === 'location') {
      view.location = payload;
      if (payload && payload.fellBack && payload.message) view.message = payload.message;
    } else if (method === 'downloads') {
      view.message = 'Downloads updated.';
    } else if (method === 'error') {
      view.phase = 'error';
      view.progress = null;
      view.message = payload.message || 'Something went wrong.';
    }
    if (redraw) redraw();
  });
}

export function renderUpdatesCard(ctx) {
  const { app, state: appState } = ctx;
  subscribe(app);

  const card = Surface('Updates');
  const body = h('div', { class: 'stack' });
  card.append(body);

  const draw = () => {
    clear(body);
    const installed = currentVersion();
    const prefs = appState.prefs.updates || {};
    const source = sourceFrom(appState.prefs);

    if (!available()) {
      body.append(h('p', { class: 'small dim', text: 'Updates are checked in the Android app. This browser build cannot install anything.' }));
      redraw = draw;
      return;
    }

    const location = view.location || saveLocation();
    if (location && location.fellBack && location.message && !view.message) view.message = location.message;

    body.append(row('Installed', installed.name ? installed.name + ' (' + installed.code + ')' : 'unknown'));
    body.append(row('Feed', source.apkUrl ? 'direct APK link' : source.repo));
    if (view.latest) body.append(row('Latest', (view.latest.version || 'unknown') + (view.latest.tag ? ' · ' + view.latest.tag : '')));
    body.append(row('Saved to', location.mode === 'folder' ? location.label : 'App storage'));

    body.append(h('p', {
      class: 'small' + (view.phase === 'error' ? ' error-text' : ' dim'),
      role: view.phase === 'error' ? 'alert' : undefined,
      text: view.message || 'Not checked yet.',
    }));

    if (view.phase === 'downloading') {
      if (view.progress != null) {
        const bar = h('div', { class: 'meter' });
        bar.append(h('span', { style: 'width:' + Math.round(view.progress * 100) + '%' }));
        body.append(bar);
      }
      body.append(Button('Cancel download', () => { cancelDownload(); }, { small: true, kind: 'ghost' }));
    }

    const actions = h('div', { class: 'row-flex' });
    actions.append(Button(view.phase === 'checking' ? 'Checking…' : 'Check now', () => {
      view.phase = 'checking';
      view.message = 'Asking the feed…';
      view.latest = null;
      requestCheck(source);
      draw();
    }, { small: true, kind: 'ghost', busy: view.phase === 'checking' }));

    if (view.phase === 'ready' && view.latest && view.latest.apkUrl) {
      actions.append(Button('Update to ' + (view.latest.version || 'newer'), () => {
        if (!canInstall()) {
          view.phase = 'needs-permission';
          view.message = 'Android has not allowed DAYFLOW to install apps yet. Allow it, come back, and tap Update again.';
          openInstallSettings();
          draw();
          return;
        }
        view.phase = 'downloading';
        view.progress = null;
        view.message = 'Starting the download…';
        requestInstall(view.latest.apkUrl);
        draw();
      }, { small: true }));
    }
    if (view.phase === 'needs-permission') {
      actions.append(Button('Open install settings', () => { openInstallSettings(); }, { small: true, kind: 'ghost' }));
    }
    body.append(actions);


    // Where to save
    const where = h('details', { class: 'advanced', open: false });
    where.append(h('summary', { class: 'advanced-summary', text: 'Where to save updates' }));
    where.append(h('p', { class: 'small dim', text: location.mode === 'folder'
      ? 'Updates are saved in "' + location.label + '". Android remembers the permission, so you will not be asked again.'
      : 'Updates are saved in the app\u2019s own storage. Pick a folder to keep the APK somewhere you can find it.' }));
    const whereRow = h('div', { class: 'row-flex' });
    whereRow.append(Button('Choose folder', () => { openFolderPicker(); }, { small: true, kind: 'ghost' }));
    if (location.mode === 'folder') {
      whereRow.append(Button('Use app storage', () => {
        clearFolder();
        view.location = { mode: 'app', label: 'App storage', uri: '' };
        view.message = 'Updates are saved in app storage again.';
        draw();
      }, { small: true, kind: 'ghost' }));
    }
    where.append(whereRow);
    body.append(where);

    // Downloaded APKs
    const downloads = listDownloads();
    const list = h('div', { class: 'stack' });
    list.append(h('p', { class: 'field-label', text: 'Downloaded updates' }));
    if (!downloads.length) {
      list.append(EmptyState('No downloaded updates yet.'));
    } else {
      for (const item of downloads) {
        const line = h('div', { class: 'diag-row' });
        line.append(h('span', { text: item.versionName + ' (' + item.versionCode + ') · ' + formatBytes(item.bytes) + ' · ' + formatDate(item.at) }));
        const buttons = h('div', { class: 'row-flex' });
        buttons.append(Button('Install', () => {
          if (!canInstall()) {
            view.phase = 'needs-permission';
            view.message = 'Android has not allowed DAYFLOW to install apps yet. Allow it, come back, and tap Install again.';
            openInstallSettings();
            draw();
            return;
          }
          installDownload(item.id);
        }, { small: true }));
        buttons.append(Button('Delete', () => { deleteDownload(item.id); view.message = 'Deleted ' + item.fileName + '.'; draw(); }, { small: true, kind: 'ghost' }));
        line.append(buttons);
        list.append(line);
      }
    }
    body.append(list);

    // Feed source
    const details = h('details', { class: 'advanced' });
    details.append(h('summary', { class: 'advanced-summary', text: 'Update source' }));
    details.append(TextField('Repository (owner/name)', source.repo, (value) => {
      app.savePrefs({ updates: { ...prefs, repo: value.trim() || DEFAULT_REPO } });
    }));
    details.append(TextField('Direct APK URL (optional)', source.apkUrl, (value) => {
      app.savePrefs({ updates: { ...prefs, apkUrl: value.trim() } });
    }));
    details.append(h('p', { class: 'small dim', text: 'A direct APK link overrides the repository. Leave it empty to read GitHub releases.' }));
    const autoRow = h('label', { class: 'switch-row' });
    const auto = h('input', { type: 'checkbox' });
    auto.checked = prefs.autoCheck !== false;
    auto.addEventListener('change', () => { app.savePrefs({ updates: { ...prefs, autoCheck: auto.checked } }); });
    autoRow.append(h('span', { text: 'Check on app open' }), auto);
    details.append(autoRow);
    body.append(details);

    redraw = draw;
  };

  draw();
  return card;
}

function row(label, value) {
  return h('div', { class: 'diag-row' }, h('span', { text: label }), h('span', { text: String(value) }));
}

/** One silent check when the app opens, if the toggle is on and a bridge exists. */
let autoChecked = false;
export function autoCheckOnOpen(app, appState) {
  if (autoChecked || !available()) return;
  const prefs = appState.prefs.updates || {};
  if (prefs.autoCheck === false) return;
  autoChecked = true;
  subscribe(app);
  requestCheck(sourceFrom(appState.prefs));
}
