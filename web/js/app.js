/**
 * Shell: boot, routing between five tabs, toast, service worker, offline state.
 * Views are pure render functions over shared state; actions live in state.js.
 */
import { openStore } from './core/store.js';
import { createApp } from './state.js';
import { h, clear } from './ui/dom.js';
import { ToastHost } from './ui/components.js';
import { ICONS } from './ui/icons.js';
import { renderHome, openCheckinSheet } from './ui/home.js';
import { onStepsEvent } from './core/steps.js';
import { T } from './core/i18n.js';
import { renderPlan } from './ui/plan.js';
import { renderHabits } from './ui/habits.js';
import { renderProgress } from './ui/progress.js';
import { renderSettings } from './ui/settings.js';
import { renderOnboarding } from './ui/onboarding.js';
import { renderJournal } from './ui/journal.js';
import { animateCounts, transitionTheme } from './ui/motion.js';
import { suggestedView, lastSeen } from './core/smart-entry.js';
import { setActiveLocale } from './core/i18n.js';
import { planTarget } from './core/time.js';

const VIEWS = {
  home: { render: renderHome, key: 'nav.home' },
  plan: { render: renderPlan, key: 'nav.plan' },
  journal: { render: renderJournal, key: 'nav.journal' },
  habits: { render: renderHabits, key: 'nav.habits' },
  progress: { render: renderProgress, key: 'nav.progress' },
  settings: { render: renderSettings, key: 'nav.settings' },
};

const scrollMemory = new Map();
let app = null;
let currentView = null;
let previousView = null;
let toastTimer = null;

let lastSkin = null;
// The day the plan builder opened itself. One prompt per day, so closing it is
// a real answer instead of a fight with the next repaint.
let planPromptDate = null;

function applyTheme(state) {
  const root = document.documentElement;
  root.dataset.theme = state.theme || 'dark';
  root.dataset.surface = state.surface || 'glass';
  root.dataset.density = state.density || 'comfortable';
  root.dataset.accent = state.prefs.accent || 'mint';
  const skin = state.prefs.skin || 'violet';
  if (lastSkin && lastSkin !== skin) {
    transitionTheme(root, () => { root.dataset.skin = skin; });
  } else {
    root.dataset.skin = skin;
  }
  lastSkin = skin;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) themeColor.setAttribute('content', state.theme === 'light' ? '#f1f4f6' : '#0b0e12');
}

/** Minutes since midnight, right now. */
function minutesNow() {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

/** A day with no blocks is a day that still needs its plan. */
function planMissing(state) {
  if (!state.profile.onboardingDone) return false;
  const day = state.days[state.today];
  if (!day) return true;
  // A day written straight out of the setup preview is a sketch: the person
  // accepted the shape before answering the day's own questions, so the builder
  // still has to run. Their rows are kept as manual blocks.
  if (day.needsBuild) return true;
  const blocks = Array.isArray(day.blocks) ? day.blocks : [];
  return blocks.length === 0;
}

/**
 * One line per tab: the glyph this build draws it with. Glyphs only - a tile
 * behind a 24px icon turns to mush on a small screen. A missing file falls back
 * to the drawn set, so the bar is never blank.
 */
const TAB_GLYPH = {
  home: 'nav-home-glyph',
  plan: 'smart-plan-glyph',
  journal: 'journal-glyph',
  habits: 'habits-glyph',
  progress: 'nav-stats-glyph',
  settings: 'settings-glyph',
};

function renderTabs(state) {
  const host = document.getElementById('tabbar');
  clear(host);
  const tabs = Object.keys(VIEWS);
  tabs.forEach((view, index) => {
    const button = h('button', {
      class: 'tab', type: 'button', role: 'tab', id: 'tab-' + view,
      'aria-selected': state.view === view ? 'true' : 'false',
      'aria-controls': 'view', tabindex: state.view === view ? '0' : '-1',
      // A narrow phone hides the inactive labels; the name stays for a screen
      // reader even when the word is not drawn.
      'aria-label': app.T(VIEWS[view].key),
    });
    // The reference art for the tab, when this build ships it; the drawn set
    // stays as the fallback so a missing file never leaves a blank tab.
    const glyph = TAB_GLYPH[view];
    if (glyph) {
      const img = h('img', { class: 'tab-art', src: 'icons/' + glyph + '.png', alt: '', width: 26, height: 26, loading: 'eager' });
      // No glyph in this build yet: draw the tab instead of showing a hole.
      img.addEventListener('error', () => {
        if (!img.parentNode) return;
        const holder = document.createElement('span');
        holder.innerHTML = ICONS[view];
        img.replaceWith(holder.firstElementChild);
      });
      button.append(img);
    } else {
      button.innerHTML = ICONS[view];
    }
    button.append(h('span', { text: app.T(VIEWS[view].key) }));
    button.addEventListener('click', () => app.setView(view));
    button.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      event.preventDefault();
      const next = (index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
      app.setView(tabs[next]);
      const target = document.getElementById('tab-' + tabs[next]);
      if (target) target.focus();
    });
    host.append(button);
  });
}

function render() {
  const state = app.state;
  // Deep modules draw in the same language as the screen around them.
  setActiveLocale(state.locale);
  applyTheme(state);
  document.body.classList.toggle('has-toast', Boolean(state.toast));
  // Screens that take the chrome away put these back when they paint.
  document.body.classList.remove('journal-focus', 'ob-focus', 'intent-focus');
  const view = document.getElementById('view');
  const bar = document.getElementById('statusbar');
  clear(bar);
  const mode = state.mode.type && state.mode.type !== 'normal' ? state.mode.type : null;
  if (mode) bar.append(h('span', { class: 'chip chip-warn', text: app.T('ui.modePrefix') + ' ' + app.T('mode.' + mode) }));
  if (!navigator.onLine) bar.append(h('span', { class: 'chip chip-warn', text: app.T('ui.offline') }));
  bar.append(h('span', { class: 'spacer' }));

  // First open: one flow, always from the welcome screen. It is skipped once a
  // day exists; nothing is inferred from a stored default.
  const needsSetup = !state.profile.onboardingDone && !state.days[state.today];
  if (needsSetup) {
    // Full-screen flow: no scroll fade over its action bar.
    document.body.classList.add('intent-focus');
    clear(view);
    view.append(renderOnboarding({ app, state, T: app.T }, (result) => {
      app.setView('home');
      // One chain: setup, then the plan builder, then Today.
      // The plan builder opens from the render path (planMissing), once, with
      // its own guard. Opening it here as well put two sheets on the screen.
    }));
    document.getElementById('tabbar').hidden = true;
    return;
  }
  document.getElementById('tabbar').hidden = false;
  document.body.dataset.view = state.view;

  if (currentView) scrollMemory.set(currentView, window.scrollY);
  currentView = state.view;
  const renderer = VIEWS[state.view] || VIEWS.home;
  const order = Object.keys(VIEWS);
  const direction = previousView && previousView !== state.view
    ? (order.indexOf(state.view) > order.indexOf(previousView) ? 'forward' : 'back')
    : null;
  previousView = state.view;
  clear(view);
  try {
    view.append(renderer.render({ app, state, T: app.T }));
  } catch (error) {
    console.error(error);
    view.append(h('div', { class: 'alert alert-error' }, h('p', { class: 'alert-text', text: app.T('error.generic') }), h('pre', { class: 'mono', text: String(error && error.message ? error.message : error) })));
  }
  if (direction) {
    view.dataset.dir = direction;
    view.classList.remove('view-enter');
    void view.offsetWidth;
    view.classList.add('view-enter');
  }
  animateCounts(view);
  renderTabs(state);
  // Nobody should have to hunt for the plan: with no plan for today, the flow
  // that builds one opens itself, once per day.
  // A gap is named, never punished with a sheet in the face: after two days
  // away the person taps for their plan instead of having it opened on them.
  const awayDays = typeof app.daysAway === 'function' ? app.daysAway() : 0;
  // The plan is a question now, not a sheet in the face: while the card is
  // asking, the flow waits to be tapped. A "not today" is an answer too.
  const askNow = typeof app.currentAsk === 'function' ? app.currentAsk() : null;
  const askLog = (state.prefs.asks && state.prefs.asks.date === state.today && state.prefs.asks.answers) || [];
  const planAsked = (askNow && askNow.key === 'plan') || askLog.some((a) => a.kind === 'plan');
  // A different pending question (energy, close) used to block the builder
  // entirely: the person got an energy card and no plan, which is exactly the
  // "it never opens and never asks" report. Only the plan card itself waits.
  const planCardShowing = Boolean(askNow && askNow.key === 'plan');
  // A question on screen outranks a sheet: never cover the card with a flow.
  // An off day has no plan by design: never open a builder on one.
  const offDay = (state.mode && state.mode.type) === 'off';
  if (state.view === 'home' && planMissing(state) && planPromptDate !== state.today && awayDays < 2 && !planAsked && !planCardShowing && !offDay
      && !document.querySelector('dialog.sheet[open]')) {
    window.requestAnimationFrame(() => {
      // Something else is already open (the setup flow's own dialog, a sheet
      // that just closed): try again on the next render instead of spending
      // today's one prompt on a moment when nothing could be shown.
      if (document.querySelector('dialog.sheet[open]')) return;
      planPromptDate = state.today;
      // Late at night the only plan worth building is tomorrow's.
      const target = planTarget(state.today, state.profile.wake, state.profile.bed, minutesNow());
      openCheckinSheet({ app, state, T: app.T }, target.late ? { date: target.date } : {});
    });
  }
  // The toast sits above the bar, not on it: the bar's real height is measured
  // rather than guessed, because it changes with the phone and the safe area.
  const barEl = document.getElementById('tabbar');
  if (barEl && !barEl.hidden) {
    const barHeight = Math.round(barEl.getBoundingClientRect().height);
    if (barHeight) document.documentElement.style.setProperty('--tabbar-h', barHeight + 'px');
  }
  // The message is part of the page, at the top of it: a fixed toast covered a
  // row's own text at some scroll positions, which is never acceptable.
  const toastHost = document.getElementById('toast-host');
  clear(toastHost);
  if (state.toast) {
    const toastEl = ToastHost(state.toast, () => { app.state.toast = null; app.emit(); });
    toastEl.classList.add('toast-inline');
    view.prepend(toastEl);
  }
  window.requestAnimationFrame(() => window.scrollTo(0, scrollMemory.get(state.view) || 0));

  // The bar's scroll edge only shows when there is something scrolled under it,
  // so a heading at rest stays at full contrast.
  let scrollFrame = 0;
  const markScroll = () => {
    scrollFrame = 0;
    document.body.classList.toggle('is-scrolled', window.scrollY > 4);
  };
  window.addEventListener('scroll', () => {
    if (!scrollFrame) scrollFrame = window.requestAnimationFrame(markScroll);
  }, { passive: true });
  markScroll();
}

function showStarting() {
  const view = document.getElementById('view');
  if (!view) return;
  clear(view);
  // Before the app exists there is no locale to read: use the table directly.
  view.append(h('div', { class: 'surface' }, h('p', { class: 'muted', text: T('ui.starting') })));
}

async function boot() {
  showStarting();
  let storage = null;
  try { storage = window.localStorage; } catch (error) { storage = null; }
  // QA hook: ?storage=memory|local skips IndexedDB (screenshots, private modes).
  const forced = new URLSearchParams(location.search).get('storage');
  const opened = await openStore({
    indexedDB: forced === 'memory' || forced === 'local' ? null : window.indexedDB,
    localStorage: forced === 'memory' ? null : storage,
  });
  app = createApp({ store: opened.store, clock: () => new Date(), storageWarning: opened.warning });
  await app.init();
  // The day is planned before it is shown: no "build your plan?" step for
  // someone who already told us how their days work.
  try { await app.ensureTodayPlan(); } catch (error) { /* an empty day is honest, a crash is not */ }
  // The phone answers asynchronously: a permission result, a fresh step count,
  // or a refusal. Without this listener the page never learns that a tap did
  // anything, which reads as a dead button.
  onStepsEvent((method, payload) => {
    if (method === 'error') {
      app.toast(app.T('habits.stepsFailed'), { kind: 'error' });
      return;
    }
    if (method === 'permission' || method === 'steps' || method === 'watching') app.emit();
  });
  try { await app.ensureHabits(); } catch (error) { /* library loads on the Habits tab */ }

  // Preview / QA hooks: only active when explicitly asked for in the URL.
  const params = new URLSearchParams(location.search);
  if (params.get('theme')) await app.setTheme(params.get('theme'));
  if (params.get('surface')) await app.setSurface(params.get('surface'));
  if (params.get('accent')) await app.setAccent(params.get('accent'));
  if (params.get('locale')) await app.setLocale(params.get('locale'));
  const requested = params.get('view') || location.hash.replace(/^#/, '');
  if (VIEWS[requested]) {
    app.state.view = requested;
  } else if (app.state.prefs.smartEntry !== false) {
    // Open on the tab that matches this hour and what is pending. A manual tab
    // choice (setView) wins from then on; this only runs on a cold open.
    const seen = lastSeen();
    const guess = suggestedView({ state: app.state, lastView: seen.view, lastSeenAt: seen.at });
    if (guess && VIEWS[guess]) app.state.view = guess;
  }
  window.planora = app;
  app.subscribe(() => {
    render();
    if (app.state.toast) {
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { if (app.state.toast) { app.state.toast = null; render(); } }, 4200);
    }
  });
  render();

  // The plan re-anchors itself to the real clock: on open, when the day
  // changes, and when the screen comes back. One guard so it never loops.
  // The plan follows the clock on every screen, not only on Home: a person who
  // opens the app on the Plan tab at 11:20 needs the 11:20 day, and nobody
  // should have to go Home first for the day to catch up with them.
  let reanchoring = false;
  const followClock = () => {
    if (reanchoring || !app) return;
    if (!app.planStale(app.state.today)) return;
    reanchoring = true;
    app.reanchor(app.state.today).catch(() => {}).finally(() => { reanchoring = false; });
  };
  followClock();
  setTimeout(followClock, 4000);
  // A phone that stays open through the morning still has a current day: the
  // check runs on its own every few minutes, and only re-plans when the day
  // has actually moved past the plan.
  setInterval(followClock, 5 * 60 * 1000);
  window.addEventListener('online', render);
  window.addEventListener('offline', render);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const today = new Date();
    const key = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
    if (app.state.today !== key) {
      app.state.today = key;
      app.emit();
      followClock();
    }
  });
  const brand = document.getElementById('brand-home');
  if (brand) brand.addEventListener('click', () => app.setView('home'));

  // Manifest shortcuts (#home, #plan) and the back button both work.
  window.addEventListener('hashchange', () => {
    const view = location.hash.replace(/^#/, '');
    if (VIEWS[view] && app.state.view !== view) app.setView(view);
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js');
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            app.toast(app.T('ui.newVersion'), {
              actionLabel: 'Reload',
              action: () => { worker.postMessage({ type: 'SKIP_WAITING' }); window.location.reload(); },
            });
          }
        });
      });
    } catch (error) {
      console.warn('Offline cache unavailable', error);
    }
  }
}

document.addEventListener('DOMContentLoaded', boot);
