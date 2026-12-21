/**
 * Static checks over the shipped web build. These catch the failures that unit
 * tests cannot see: a missing precached file, an external font, an inline
 * handler that a CSP would block, a translation that drifted, a placeholder
 * button that does nothing.
 * Run: node tests/static-check.mjs
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const web = join(root, 'web');
const results = [];
const fail = (name, detail) => results.push({ ok: false, name, detail });
const pass = (name) => results.push({ ok: true, name });

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const webFiles = walk(web).map((f) => relative(web, f));
const read = (path) => readFileSync(join(web, path), 'utf8');

// 1. index.html references resolve
{
  const html = read('index.html');
  const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map((m) => m[1]).filter((r) => !r.startsWith('http') && !r.startsWith('data:'));
  const missing = refs.filter((ref) => !existsSync(join(web, ref.replace(/^\.\//, ''))));
  missing.length ? fail('index.html references exist', missing.join(', ')) : pass('index.html references exist');
}

// 2. service worker precache covers the app and every listed file exists
{
  const sw = read('sw.js');
  const listed = [...sw.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]).filter(Boolean);
  const missing = listed.filter((file) => !existsSync(join(web, file)));
  missing.length ? fail('service worker files exist', missing.join(', ')) : pass('service worker files exist');
  const required = webFiles.filter((f) => (f.endsWith('.js') || f.endsWith('.css')) && f !== 'sw.js' && !listed.includes(f));
  required.length ? fail('every script and stylesheet is precached', required.join(', ')) : pass('every script and stylesheet is precached');
  /const VERSION = 'dayflow-v\d/.test(sw) ? pass('service worker is versioned') : fail('service worker is versioned', 'no VERSION constant');
}

// 3. manifest icons exist at the stated sizes
{
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const problems = [];
  for (const icon of manifest.icons) {
    if (!existsSync(join(web, icon.src))) { problems.push(icon.src + ' missing'); continue; }
    const buffer = readFileSync(join(web, icon.src));
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    const expected = Number(icon.sizes.split('x')[0]);
    if (width !== expected || height !== expected) problems.push(icon.src + ' is ' + width + 'x' + height);
  }
  if (!manifest.icons.some((i) => i.purpose === 'maskable')) problems.push('no maskable icon');
  if (!manifest.display || manifest.display !== 'standalone') problems.push('display is not standalone');
  problems.length ? fail('manifest icons match their sizes', problems.join('; ')) : pass('manifest icons match their sizes');
}

// 4. no inline scripts or inline event handlers (CSP would block them)
{
  const html = read('index.html');
  const inlineScript = /<script(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/.test(html);
  const inlineHandler = /\son[a-z]+\s*=\s*"/i.test(html);
  const csp = /Content-Security-Policy/.test(html);
  inlineScript || inlineHandler ? fail('no inline script or handlers', 'inline script or handler found') : pass('no inline script or handlers');
  csp ? pass('CSP meta tag present') : fail('CSP meta tag present', 'missing');
}

// 5. no external requests: fonts, CDNs, analytics
{
  const offenders = [];
  for (const file of webFiles.filter((f) => /\.(js|css|html|webmanifest)$/.test(f))) {
    const text = read(file);
    for (const match of text.matchAll(/https?:\/\/[^\s'"`)]+/g)) {
      const url = match[0];
      if (url.includes('www.w3.org')) continue; // SVG namespace identifiers
      offenders.push(file + ' -> ' + url);
    }
    if (/@import\s+url\(/.test(text)) offenders.push(file + ' -> @import');
  }
  offenders.length ? fail('no external network references', offenders.join('; ')) : pass('no external network references');
}

// 6. no placeholder buttons or dead handlers
{
  const offenders = [];
  for (const file of webFiles.filter((f) => f.endsWith('.js'))) {
    const text = read(file);
    if (/\balert\s*\(/.test(text)) offenders.push(file + ': alert()');
    if (/TODO|FIXME|coming soon/i.test(text)) offenders.push(file + ': TODO marker');
    if (/onclick="alert/.test(text)) offenders.push(file + ': alert handler');
    if (/href="#"[\s\S]{0,40}>[^<]*<(?!\/a)/.test(text)) offenders.push(file + ': dead link');
  }
  offenders.length ? fail('no placeholder buttons', offenders.join('; ')) : pass('no placeholder buttons');
}

// 7. translations stay in step, no sentence is built by concatenation
{
  const source = read('js/core/i18n.js');
  const module = await import('../web/js/core/i18n.js');
  const en = Object.keys(module.STRINGS.en);
  const hi = Object.keys(module.STRINGS['hi-Latn']);
  const missingHi = en.filter((key) => !hi.includes(key));
  const extraHi = hi.filter((key) => !en.includes(key));
  missingHi.length || extraHi.length
    ? fail('both locales define the same keys', 'missing: ' + missingHi.join(',') + ' extra: ' + extraHi.join(','))
    : pass('both locales define the same keys');
  const concatenated = en.filter((key) => module.STRINGS.en[key].includes("' + ") || module.STRINGS.en[key].includes('" + '));
  concatenated.length ? fail('no concatenated sentences', concatenated.join(',')) : pass('no concatenated sentences');
  source.includes('export function t(') ? pass('translation lookup exists') : fail('translation lookup exists', 'missing t()');
}

// 8. generated data matches its JSON source
{
  const pairs = [['habits.json', 'habits.js', 'HABIT_LIBRARY'], ['calendar.json', 'calendar.js', 'CALENDAR_SUGGESTIONS'], ['student.json', 'student.js', 'STUDENT_PRESET']];
  const problems = [];
  for (const [json, js, name] of pairs) {
    const source = JSON.parse(readFileSync(join(root, 'data', json), 'utf8'));
    const mod = await import('../web/js/data/' + js);
    if (JSON.stringify(source) !== JSON.stringify(mod[name])) problems.push(js + ' is out of date');
  }
  problems.length ? fail('generated data matches data/*.json', problems.join('; ')) : pass('generated data matches data/*.json');
}

// 9. design tokens in CSS match assets/tokens.json
{
  const tokens = JSON.parse(readFileSync(join(root, 'assets/tokens.json'), 'utf8'));
  const css = read('css/tokens.css');
  const problems = [];
  for (const theme of ['dark', 'light']) {
    for (const [key, value] of Object.entries(tokens[theme])) {
      if (!css.toLowerCase().includes(value.toLowerCase())) problems.push(theme + '.' + key + ' ' + value + ' not found');
    }
  }
  if (!css.includes('--tap: ' + tokens.tap + 'px')) problems.push('tap target token missing');
  problems.length ? fail('CSS tokens match assets/tokens.json', problems.join('; ')) : pass('CSS tokens match assets/tokens.json');
}

// 10. the shipped folder holds no private material
{
  const offenders = webFiles.filter((f) => /(^|\/)prompts\/|(^|\/)backups\/|\.jks$|\.keystore$|\.apk$|\.aab$|(^|\/)fixtures\/|(^|\/)tests\//i.test(f));
  offenders.length ? fail('web/ holds only shippable assets', offenders.join(', ')) : pass('web/ holds only shippable assets');
}

// 11. accessibility basics in the shell
{
  const html = read('index.html');
  const problems = [];
  if (!/<html[^>]+lang="/.test(html)) problems.push('html lang');
  if (!/viewport-fit=cover/.test(html)) problems.push('safe-area viewport');
  if (!/<main/.test(html)) problems.push('main landmark');
  if (!/aria-live/.test(html)) problems.push('live region');
  const css = read('css/app.css');
  if (!/:focus-visible/.test(css)) problems.push('focus-visible styles');
  if (!/prefers-reduced-motion/.test(css)) problems.push('reduced motion');
  if (!/--tap: 48px/.test(read('css/tokens.css'))) problems.push('48px tap target');
  if (!/@media \(max-width: 360px\)/.test(css)) problems.push('320px layout');
  problems.length ? fail('accessibility basics present', problems.join(', ')) : pass('accessibility basics present');
}

// 12. the AI boundary ships local-only
{
  const contract = readFileSync(join(root, 'contracts/insights.ts'), 'utf8');
  const app = read('js/state.js');
  const problems = [];
  if (/api[_-]?key/i.test(contract)) problems.push('contract mentions an api key');
  if (/\bfetch\s*\(/.test(app)) problems.push('state.js makes a network call');
  if (!/kind:'local'/.test(contract.replace(/\s+/g, ''))) problems.push('no local provider');
  problems.length ? fail('insight provider is local only', problems.join('; ')) : pass('insight provider is local only');
}

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log((r.ok ? 'ok   ' : 'FAIL ') + r.name + (r.detail ? ' -> ' + r.detail : ''));
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' static checks passed');
if (failed.length) process.exitCode = 1;
