/*
 * Offline shell. Static, same-origin assets only - backups and user data are
 * never cached (they live in IndexedDB, not in the HTTP cache).
 * Updates are staged: a new worker waits until the page asks for it.
 */
const VERSION = 'planora-v59-2026-12-22';
const PRECACHE = [
  './', './index.html', './css/tokens.css', './css/app.css', './css/skins.css',
  './js/app.js', './js/state.js', './js/boot-guard.js',
  './js/core/time.js', './js/core/rules.js', './js/core/student.js', './js/core/examplan.js', './js/core/ramp.js', './js/core/learn.js', './js/core/asks.js', './js/core/timing.js', './js/core/icon.js', './js/core/labels.js', './js/core/tasktype.js', './js/core/days.js', './js/core/contrast.js', './js/core/habits.js', './js/core/intensity.js', './js/core/library-profiles.js',
  './js/core/goals.js', './js/core/sleep.js', './js/core/insights.js', './js/core/progress.js',
  './js/core/backup.js', './js/core/store.js',
  './js/core/changes.js', './js/core/metrics.js', './js/core/routine.js', './js/core/i18n.js', './js/core/intent.js', './js/core/notify.js', './js/core/steps.js', './js/core/trackers.js', './js/core/smart-entry.js',
  './js/data/habits.js', './js/data/calendar.js', './js/data/student.js', './js/data/tokens.js', './js/gallery.js', './gallery.html',
  './js/ui/dom.js', './js/ui/icons.js', './js/ui/motion.js',
  './js/ui/journal.js', './js/ui/doneflow.js',
  './js/ui/charts.js',
  './js/ui/metrics-view.js',
  './js/ui/components.js', './js/ui/flow.js', './js/ui/home.js', './js/ui/plan.js',
  './js/ui/habits.js', './js/ui/progress.js', './js/ui/settings.js', './js/ui/onboarding.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png',
  './icons/planora-logo-glyph.png', './icons/favicon-32.png', './icons/apple-touch-icon.png',
  // the tab bar draws these six on every screen, so they ship in the shell
  './icons/nav-home-glyph.png', './icons/smart-plan-glyph.png', './icons/journal-glyph.png',
  './icons/habits-glyph.png', './icons/nav-stats-glyph.png', './icons/settings-glyph.png',
  './manifest.webmanifest', './fonts/InterVariable.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith('planora-') && key !== VERSION).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never proxy another origin
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cached = await caches.match('./index.html');
      try {
        const fresh = await fetch(request);
        const cache = await caches.open(VERSION);
        cache.put('./index.html', fresh.clone());
        return fresh;
      } catch (error) {
        return cached || new Response('Offline and no cached shell yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const fresh = await fetch(request);
      if (fresh.ok) {
        const cache = await caches.open(VERSION);
        cache.put(request, fresh.clone());
      }
      return fresh;
    } catch (error) {
      return new Response('', { status: 504 });
    }
  })());
});
