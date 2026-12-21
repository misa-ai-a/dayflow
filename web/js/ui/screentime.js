/**
 * Screen time card for Progress.
 *
 * Three states, and it says which one it is in plainly:
 *  - no native bridge (browser build): the feature is not available here
 *  - bridge, no permission: an explanation and one button to Android settings
 *  - bridge with permission: today's total and the apps that used it
 *
 * A dim debug line at the bottom reports bridge, permission and how many days
 * were read, so a tester can tell a permission problem from a bridge problem
 * without a console.
 */
import { h, clear } from './dom.js';
import { Surface, Button, EmptyState } from './components.js';
import { humanDuration } from '../core/time.js';
import { bridge, hasAccess, openSettings, readDays, toSnapshots, shouldReplace, logDebug } from '../core/screentime.js';

let detach = null;

export function renderScreenTimeCard(ctx) {
  const { app, state, T } = ctx;
  if (detach) { detach(); detach = null; }

  const card = Surface(T('screentime.title'));
  const body = h('div', { class: 'stack' });
  card.append(body);

  const draw = () => {
    clear(body);
    const api = bridge();
    if (!api) {
      body.append(h('p', { class: 'small dim', text: T('screentime.browser') }));
      body.append(debugLine(T, false, false, 0));
      return;
    }
    if (!hasAccess()) {
      body.append(h('p', { class: 'small', text: T('screentime.offBody') }));
      body.append(Button(T('screentime.enable'), () => { openSettings(); }, { small: true }));
      body.append(debugLine(T, true, false, 0));
      return;
    }
    const payload = readDays(7);
    const snapshots = toSnapshots(payload);
    const fresh = snapshots.filter((snap) => shouldReplace(app.screenTimeFor(snap.date), snap));
    if (fresh.length) app.saveScreenTime(fresh).catch(() => {});
    const today = snapshots.find((snap) => snap.date === state.today) || app.screenTimeFor(state.today);
    if (!today || !today.totalMs) {
      body.append(EmptyState(T('screentime.none')));
    } else {
      body.append(h('p', { class: 'metric', text: T('screentime.total', { total: humanDuration(Math.round(today.totalMs / 60000)) }) }));
      const list = h('ul', { class: 'screen-apps' });
      for (const item of (today.apps || []).slice(0, 5)) {
        list.append(h('li', {}, h('span', { text: item.label || item.pkg }), h('span', { class: 'dim', text: humanDuration(Math.round((item.ms || 0) / 60000)) })));
      }
      body.append(h('p', { class: 'small dim', text: T('screentime.top') }), list);
    }
    body.append(debugLine(T, true, true, snapshots.length));
  };

  draw();

  // Coming back from Android settings re-draws the card, so the button's effect
  // is visible without leaving Progress.
  const onVisible = () => { if (!document.hidden) draw(); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', onVisible);
  detach = () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', onVisible);
  };

  return card;
}

function debugLine(T, hasBridge, access, days) {
  logDebug({ bridge: hasBridge, access, days, totalMs: 0 });
  return h('p', { class: 'small dim', text: T('screentime.debug', { bridge: hasBridge ? 'yes' : 'no', access: access ? 'yes' : 'no', days: String(days) }) });
}
