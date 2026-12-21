// Regenerate web/js/data/*.js from data/*.json so the app can import them as
// ES modules (no fetch, works offline and from file:// in the Android wrapper).
import { readFileSync, writeFileSync } from 'node:fs';

const pairs = [
  ['habits.json', 'HABIT_LIBRARY', 'habits.js'],
  ['calendar.json', 'CALENDAR_SUGGESTIONS', 'calendar.js'],
  ['student.json', 'STUDENT_PRESET', 'student.js'],
  ['../assets/tokens.json', 'TOKENS', 'tokens.js'],
];
const head = '// Generated from data/*.json by tools/gen-data.mjs. Edit the JSON source, then re-run.\n';
for (const [src, name, out] of pairs) {
  const value = JSON.parse(readFileSync(new URL('../data/' + src, import.meta.url), 'utf8'));
  const body = out === 'tokens.js'
    ? 'export default ' + JSON.stringify(value, null, 2) + ';\n'
    : 'export const ' + name + ' = ' + JSON.stringify(value, null, 2) + ';\n';
  writeFileSync(new URL('../web/js/data/' + out, import.meta.url), head + body);
  console.log('wrote web/js/data/' + out);
}
