/**
 * One list of everything the app can track, with how it gets filled: from the
 * phone (auto) or from the person (manual). Turning one off hides it everywhere
 * and deletes nothing.
 */
// Every row carries both languages: the name it shows and the line under it
// follow the language the app is in, and the key never changes.
export const TRACKERS = Object.freeze([
  { key: 'steps', label: 'Steps', hiLabel: 'Steps', mode: 'auto', note: 'Phone counter', hiNote: 'Phone ka counter' },
  { key: 'movement', label: 'Movement', hiLabel: 'Movement', mode: 'auto', note: 'Walk block, otherwise the walking habit', hiNote: 'Walk block, warna walking habit' },
  { key: 'study', label: 'Study', hiLabel: 'Study', mode: 'auto', note: 'Timer and class blocks', hiNote: 'Timer aur class blocks' },
  { key: 'screen', label: 'Screen time', hiLabel: 'Screen time', mode: 'auto', note: 'Usage access', hiNote: 'Usage access', offNote: 'Needs a permission, so it is off by default', hiOffNote: 'Permission chahiye, isliye default off' },
  { key: 'sleep', label: 'Sleep', hiLabel: 'Sleep', mode: 'manual', note: 'Night check-in', hiNote: 'Raat ka check-in' },
  { key: 'habits', label: 'Habits', hiLabel: 'Habits', mode: 'manual', note: 'Habits tab', hiNote: 'Aadat tab' },
  { key: 'journal', label: 'Journal', hiLabel: 'Journal', mode: 'manual', note: 'Two lines, at night', hiNote: 'Do line, raat ko' },
  { key: 'mood', label: 'Mood', hiLabel: 'Mood', mode: 'manual', note: 'Check-in', hiNote: 'Check-in' },
  { key: 'energy', label: 'Energy', hiLabel: 'Energy', mode: 'manual', note: 'Check-in', hiNote: 'Check-in' },
  { key: 'water', offNote: 'Optional: turn it on when you want it', hiOffNote: 'Optional hai, jab chahiye tab on karo', label: 'Water', hiLabel: 'Paani', mode: 'manual', note: 'When you remember', hiNote: 'Jab yaad rahe' },
  { key: 'weight', offNote: 'Optional: turn it on when you want it', hiOffNote: 'Optional hai, jab chahiye tab on karo', label: 'Weight', hiLabel: 'Vajan', mode: 'manual', note: 'Once a week', hiNote: 'Hafte me ek baar' },
  { key: 'food', offNote: 'Optional: turn it on when you want it', hiOffNote: 'Optional hai, jab chahiye tab on karo', label: 'Food', hiLabel: 'Food', mode: 'manual', note: 'After a meal', hiNote: 'Khaane ke baad' },
]);

/** A tracker's name in the language asked for. */
export function trackerName(tracker, locale = 'en') {
  return locale === 'hi-Latn' ? (tracker.hiLabel || tracker.label) : tracker.label;
}

/** Its one-line note, or the reason it is off. */
export function trackerNote(tracker, locale = 'en', off = false) {
  if (locale === 'hi-Latn') return off && tracker.hiOffNote ? tracker.hiOffNote : (tracker.hiNote || tracker.note);
  return off && tracker.offNote ? tracker.offNote : tracker.note;
}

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
