/**
 * One line a person can read for a change the planner made to their day:
 * what it did, why, and the minutes before and after. Internal codes never
 * reach the screen.
 */
import { t } from './i18n.js';

const WHAT_KEYS = {
  dropped: 'change.what.dropped',
  shrunk: 'change.what.shrunk',
  split: 'change.what.split',
  moved: 'change.what.moved',
  added: 'change.what.added',
};

export function changeWords(change, locale = 'en') {
  if (!change) return '';
  // Every word here comes from the string table: no enum, no code, no language
  // mixing on a line a person reads.
  const whatKey = WHAT_KEYS[change.type];
  const what = whatKey ? t(locale, whatKey) : t(locale, 'change.what.added');
  const whyKey = 'reason.' + change.reason;
  const why = change.reason ? t(locale, whyKey) : '';
  const numbers = change.before != null && change.after != null && change.before !== change.after
    ? ' · ' + change.before + ' → ' + change.after + ' ' + t(locale, 'ui.minShort')
    : '';
  // An unknown code is not shown: a line either names a reason or says nothing.
  const line = what + (why && why !== whyKey ? ' · ' + why : '') + numbers;
  return line.charAt(0).toUpperCase() + line.slice(1);
}
