/**
 * One line a person can read for a change the planner made to their day:
 * what it did, why, and the minutes before and after. Internal codes never
 * reach the screen.
 */
import { REASON_TEXT } from './rules.js';

const WHAT = {
  dropped: 'hata diya',
  shrunk: 'chhota kiya',
  split: 'do hisson me baanta',
  moved: 'aage badhaya',
  added: 'joda',
};

/** Reasons the planner uses that the shared table does not name yet. */
const WHY = {
  HEAVY_DAY: 'din bhaari tha',
};

export function changeWords(change) {
  if (!change) return '';
  const what = WHAT[change.type] || change.type || 'badla';
  const why = WHY[change.reason] || REASON_TEXT[change.reason] || change.reason || '';
  const numbers = change.before != null && change.after != null && change.before !== change.after
    ? ' · ' + change.before + ' → ' + change.after + ' min'
    : '';
  const line = what + (why ? ' · ' + why : '') + numbers;
  return line.charAt(0).toUpperCase() + line.slice(1);
}
