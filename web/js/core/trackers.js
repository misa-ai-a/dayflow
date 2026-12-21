/**
 * One list of everything the app can track, with how it gets filled: from the
 * phone (auto) or from the person (manual). Turning one off hides it everywhere
 * and deletes nothing.
 */
export const TRACKERS = Object.freeze([
  { key: 'steps', label: 'Steps', mode: 'auto', note: 'Phone ka counter' },
  { key: 'movement', label: 'Movement', mode: 'auto', note: 'Steps aur walk blocks' },
  { key: 'study', label: 'Study', mode: 'auto', note: 'Timer aur class blocks' },
  { key: 'screen', label: 'Screen time', mode: 'auto', note: 'Usage access' },
  { key: 'sleep', label: 'Sleep', mode: 'manual', note: 'Raat ka check-in' },
  { key: 'habits', label: 'Habits', mode: 'manual', note: 'Aadat tab' },
  { key: 'journal', label: 'Journal', mode: 'manual', note: 'Do line, raat ko' },
  { key: 'mood', label: 'Mood', mode: 'manual', note: 'Check-in' },
  { key: 'energy', label: 'Energy', mode: 'manual', note: 'Check-in' },
  { key: 'water', label: 'Water', mode: 'manual', note: 'Jab yaad rahe' },
  { key: 'weight', label: 'Weight', mode: 'manual', note: 'Hafte me ek baar' },
  { key: 'food', label: 'Food', mode: 'manual', note: 'Khaane ke baad' },
]);

export const TRACKER_DEFAULTS = Object.freeze({
  steps: true, movement: true, study: true, screen: false, sleep: true,
  habits: true, journal: true, mood: true, energy: true, water: false, weight: false, food: false,
});

export function trackerList() {
  return TRACKERS.map((tracker) => ({ ...tracker }));
}

/** A tracker is on unless the saved preference says otherwise. */
export function trackerOn(prefs, key) {
  const saved = prefs && prefs.tracking ? prefs.tracking[key] : undefined;
  if (typeof saved === 'boolean') return saved;
  return TRACKER_DEFAULTS[key] !== false;
}

/** Only the trackers that are on, in the order the list above gives. */
export function activeTrackers(prefs) {
  return TRACKERS.filter((tracker) => trackerOn(prefs, tracker.key));
}
