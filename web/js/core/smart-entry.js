/**
 * Which tab the app opens on.
 *
 * The rule is plain: the tab that matches what this person is doing at this
 * hour, adjusted by what is actually pending. It never overrides a choice the
 * user made by hand, and the whole thing is one switch in Settings.
 *
 * Nothing new is added to the app: this only picks among the tabs that exist.
 */
export const ENTRY_WINDOWS = Object.freeze([
  { from: 5 * 60, to: 11 * 60, view: 'home' },      // morning: what is next
  { from: 11 * 60, to: 17 * 60, view: 'plan' },     // middle of the day: the plan
  { from: 17 * 60, to: 21 * 60, view: 'journal' },  // evening: how it went
  { from: 21 * 60, to: 24 * 60, view: 'journal' },  // night: two lines, then sleep
  { from: 0, to: 5 * 60, view: 'home' },            // small hours: back to today
]);

const VIEWS = new Set(['home', 'plan', 'journal', 'habits', 'progress', 'settings']);

function minutesOfDay(date) {
  return date.getHours() * 60 + date.getMinutes();
}

function windowView(minutes) {
  const hit = ENTRY_WINDOWS.find((w) => minutes >= w.from && minutes < w.to);
  return hit ? hit.view : 'home';
}

function nextBlockSoon(state, now, withinMinutes = 30) {
  const today = state && state.today;
  const day = state && state.days && today ? state.days[today] : null;
  const blocks = ((day && day.blocks) || []).filter((b) => !b.locked && (!b.status || b.status === 'unknown'));
  const nowMinutes = minutesOfDay(now);
  return blocks.some((block) => {
    const [h, m] = String(block.startLabel || '').split(':').map(Number);
    if (!Number.isFinite(h)) return false;
    const start = h * 60 + (Number.isFinite(m) ? m : 0);
    return start >= nowMinutes - 5 && start <= nowMinutes + withinMinutes;
  });
}

function habitOpen(state) {
  const habits = (state && state.habits) || [];
  if (!habits.length) return false;
  const today = state && state.today;
  const logged = new Set(((state && state.events) || []).filter((e) => e.date === today && e.habitId).map((e) => e.habitId));
  return habits.some((habit) => !habit.pausedAt && !habit.archivedAt && !logged.has(habit.id));
}

function journalEmpty(state) {
  const today = state && state.today;
  const entry = state && state.journal ? state.journal[today] : null;
  if (!entry) return true;
  return !Object.values(entry).some((value) => typeof value === 'string' && value.trim());
}

/**
 * The tab to open. `lastView` is the view the person was on when they left, and
 * `lastSeenAt` when that was: a quick return goes back to the same place.
 */
export function suggestedView({ state, now = new Date(), lastView = null, lastSeenAt = null, explicit = false } = {}) {
  // A choice made by hand always wins; so does a return within the same stretch.
  if (explicit) return null;
  if (lastView && VIEWS.has(lastView) && lastSeenAt) {
    const gapMinutes = (now.getTime() - new Date(lastSeenAt).getTime()) / 60000;
    if (gapMinutes >= 0 && gapMinutes <= 120) return lastView;
  }
  const base = windowView(minutesOfDay(now));
  const minutes = minutesOfDay(now);
  if (nextBlockSoon(state, now)) return 'home';
  // Late afternoon is when habits get forgotten; after that the evening check
  // and the night check-in matter more.
  if (habitOpen(state) && minutes >= 16 * 60 && minutes < 18 * 60) return 'habits';
  if (base === 'journal' && !journalEmpty(state) && minutes >= 21 * 60) return 'progress';
  return base;
}

/** Remember where the person was, so the next open can honour it. */
export function rememberView(view) {
  try {
    localStorage.setItem('dayflow.lastView', JSON.stringify({ view, at: new Date().toISOString() }));
  } catch (error) { /* private mode: nothing to remember */ }
}

export function lastSeen() {
  try {
    const raw = localStorage.getItem('dayflow.lastView');
    if (!raw) return { view: null, at: null };
    const parsed = JSON.parse(raw);
    return { view: parsed && parsed.view ? parsed.view : null, at: parsed && parsed.at ? parsed.at : null };
  } catch (error) {
    return { view: null, at: null };
  }
}
