/**
 * Every shipped script must at least parse. A duplicate binding in one module
 * takes the whole app down before it can render anything, and the unit tests do
 * not import the UI modules, so they will not catch it.
 */
import { readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const files = [];
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full);
    else if (entry.endsWith('.js') || entry.endsWith('.mjs')) files.push(full);
  }
}
walk(path.join(ROOT, 'web'));
walk(path.join(ROOT, 'tests'));

let failed = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (error) {
    failed += 1;
    console.log('SYNTAX FAIL ' + path.relative(ROOT, file));
    console.log(String(error.stderr || error.message).split('\n').slice(0, 4).join('\n'));
  }
}
console.log(failed ? failed + ' file(s) failed to parse' : files.length + ' files parse');
process.exit(failed ? 1 : 0);
