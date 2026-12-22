/**
 * Static checks over the Android sources.
 *
 * A Kotlin compile error costs a whole build cycle, and the web side never sees
 * it: the app compiles or it does not. These two checks run in a second and
 * catch the mistakes a compiler would, from here:
 *
 *  1. Every call written without a receiver (`peek()`, `register()`) must resolve
 *     to a function defined in the project, or to an explicitly allowed external
 *     one. A typo like `register()` where the function is `peek()` shows up as
 *     an unresolved name instead of a failed CI run.
 *  2. Every native method the web calls through a bridge must exist in a
 *     *Bridge.kt with @JavascriptInterface, so a page cannot call into nothing.
 *
 * Run: node --test tests/kotlin.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const android = join(root, 'android', 'app', 'src', 'main', 'java');
const web = join(root, 'web');

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

/** Comments and string literals carry words that look like calls. Drop them. */
function strip(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    if (src.startsWith('/*', i)) {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      out.push(src.slice(i, stop).replace(/[^\n]/g, ''));
      i = stop;
    } else if (src.startsWith('//', i)) {
      const end = src.indexOf('\n', i);
      i = end < 0 ? n : end;
    } else if (src[i] === '"') {
      let j = i + 1;
      while (j < n && src[j] !== '"') {
        if (src[j] === '\\') j += 1;
        j += 1;
      }
      out.push('""');
      i = j + 1;
    } else if (src[i] === "'") {
      let j = i + 1;
      while (j < n && src[j] !== "'") {
        if (src[j] === '\\') j += 1;
        j += 1;
      }
      out.push("''");
      i = j + 1;
    } else {
      out.push(src[i]);
      i += 1;
    }
  }
  return out.join('');
}

const KEYWORDS = new Set(['if', 'for', 'while', 'when', 'return', 'catch', 'try', 'else', 'switch', 'throw', 'super', 'do', 'fun', 'val', 'var', 'class', 'object', 'interface', 'constructor', 'is', 'in', 'as', 'package', 'import', 'get', 'set', 'init', 'companion', 'suspend', 'override', 'private', 'public', 'internal', 'inline', 'lateinit', 'const', 'data', 'enum', 'sealed', 'annotation', 'operator', 'infix', 'tailrec', 'external', 'open', 'abstract', 'final', 'by']);

/**
 * Calls written without a receiver that are real API: stdlib, or a member of the
 * implicit receiver inside apply/use/with, or a superclass method. Everything
 * else must be defined in this project. Add to this list only after checking the
 * API exists - that check is the point of the list.
 */
const ALLOWED_EXTERNAL = new Set([
  'arrayOf', 'emptyArray', 'emptyList', 'listOf', 'longArrayOf', 'mapOf', 'mutableListOf',
  'maxOf', 'minOf', 'require', 'check', 'error', 'println',
  'add', 'addFlags', 'enableVibration', 'getSystemService', 'jobFinished', 'mkdirs',
  'setContentView', 'setDescription', 'setIntent', 'setShowBadge', 'startForeground',
  'stopSelf', 'onCreate', 'onStartCommand', 'onDestroy', 'onBind', 'onReceive',
]);

const sources = existsSync(android)
  ? walk(android).filter((f) => f.endsWith('.kt'))
  : [];

const stripped = new Map(sources.map((f) => [f, strip(readFileSync(f, 'utf8'))]));

const defined = new Set();
const DECL = /\b(?:fun|val|var|class|object|interface)\s+(?:<[^>]*>\s*)?(?:[\w.<>?, ]*\.)?(\w+)\s*[({:=<]/g;
for (const src of stripped.values()) {
  for (const m of src.matchAll(DECL)) if (!KEYWORDS.has(m[1])) defined.add(m[1]);
}

test('kotlin: android sources are present', () => {
  assert.ok(sources.length > 0, 'no .kt files found under android/app/src/main/java');
});

test('kotlin: every call without a receiver resolves to something defined', () => {
  const unresolved = [];
  for (const [file, src] of stripped) {
    const lines = src.split('\n');
    lines.forEach((line, index) => {
      for (const m of line.matchAll(/(?<![.\w])([A-Za-z_]\w*)\s*\(/g)) {
        const name = m[1];
        if (KEYWORDS.has(name)) continue;
        // A capitalised name is a type: a constructor, an annotation, a cast.
        if (/^[A-Z]/.test(name)) continue;
        if (defined.has(name) || ALLOWED_EXTERNAL.has(name)) continue;
        unresolved.push(relative(root, file) + ':' + (index + 1) + ' ' + name + '()');
      }
    });
  }
  assert.deepEqual(unresolved, [], 'these calls name a function that does not exist:\n' + unresolved.join('\n'));
});

test('kotlin: every native method the web calls exists on a bridge', () => {
  const bridges = sources.filter((f) => /Bridge\.kt$/.test(f));
  const exposed = new Set();
  for (const file of bridges) {
    const src = stripped.get(file);
    const marker = src.indexOf('@JavascriptInterface');
    if (marker < 0) continue;
    for (const m of src.matchAll(/@JavascriptInterface\s+(?:public\s+)?fun\s+(\w+)\s*\(/g)) exposed.add(m[1]);
  }
  const missing = [];
  for (const file of walk(web).filter((f) => f.endsWith('.js'))) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/\b(?:bridge|alerts|notify|native|steps|icons|update|usage)\s*\??\.\s*(\w+)\s*\(/g)) {
      const name = m[1];
      if (exposed.has(name)) continue;
      // Anything a bridge does not expose is a bug only when it looks like ours.
      if (/^(set|get|request|open|send|state|permission|today|steps|start|stop|schedule|cancel|clear|pending|fired|exact|test|list|apply|stepsDebug|notificationState|notificationSettings)/.test(name)) {
        missing.push(relative(root, file) + ' ' + name + '()');
      }
    }
  }
  assert.deepEqual(missing, [], 'the web calls native methods that no bridge exposes:\n' + missing.join('\n'));
});


test('kotlin: every notification surface uses the Planora small icon', () => {
  for (const file of ['AlertNotifier.kt', 'ReminderReceiver.kt', 'StepsService.kt', 'FocusService.kt']) {
    const src = readFileSync(join(android, 'com', 'planora', 'app', file), 'utf8');
    assert.match(src, /setSmallIcon\(R\.drawable\.ic_stat_planora\)/, file + ' small icon');
    if (file !== 'FocusService.kt') {
      assert.match(src, /setLargeIcon\(NotificationIcons\.launcherLargeIcon\(/, file + ' launcher large icon');
      assert.match(src, /setContentTitle\("Planora"\)/, file + ' Planora title');
    }
  }
});

test('kotlin: visible notification channel names are Planora and IDs stay stable', () => {
  const reminders = readFileSync(join(android, 'com', 'planora', 'app', 'NotificationsBridge.kt'), 'utf8');
  const alerts = readFileSync(join(android, 'com', 'planora', 'app', 'AlertNotifier.kt'), 'utf8');
  const steps = readFileSync(join(android, 'com', 'planora', 'app', 'StepsService.kt'), 'utf8');
  assert.match(reminders, /"reminders_v1" to "Planora reminders"/);
  assert.match(alerts, /CHANNEL_PREFIX = "dayflow-alert-"/);
  assert.match(steps, /CHANNEL_ID = "dayflow-steps"/);
  assert.match(steps, /NotificationChannel\(CHANNEL_ID, "Planora steps"/);
});

test('kotlin: 24dp notification status glyph is a white transparent vector', () => {
  const res = join(root, 'android', 'app', 'src', 'main', 'res');
  const vectorPath = join(res, 'drawable', 'ic_stat_planora.xml');
  const vector = readFileSync(vectorPath, 'utf8');
  assert.match(vector, /android:width="24dp"/);
  assert.match(vector, /android:height="24dp"/);
  assert.match(vector, /android:fillColor="#FFFFFFFF"/);
  assert.equal((vector.match(/<path\b/g) || []).length, 1, 'one white silhouette path');
  assert.doesNotMatch(vector, /android:fillColor="#(?!FFFFFFFF)[0-9A-Fa-f]{6,8}"/);
  for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
    assert.equal(existsSync(join(res, 'drawable-' + density, 'ic_stat_planora.png')), false,
      'no duplicate density variant for ' + density);
  }
});

test('kotlin: adaptive launcher icon layers and three aliases resolve', () => {
  const res = join(root, 'android', 'app', 'src', 'main', 'res');
  const manifest = readFileSync(join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
  const application = manifest.match(/<application\b[\s\S]*?>/)?.[0] || '';
  assert.match(application, /android:icon="@mipmap\/ic_launcher"/);
  assert.match(application, /android:roundIcon="@mipmap\/ic_launcher_round"/);
  const aliases = [...manifest.matchAll(/<activity-alias\b[\s\S]*?<\/activity-alias>/g)].map((m) => m[0]);
  assert.equal(aliases.length, 3, 'three launcher aliases');
  for (const alias of aliases) {
    assert.match(alias, /android:icon="@mipmap\/ic_launcher"/);
    assert.match(alias, /android:roundIcon="@mipmap\/ic_launcher_round"/);
    assert.match(alias, /android:label="Planora"/);
  }
  for (const name of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
    const xml = readFileSync(join(res, 'mipmap-anydpi-v26', name), 'utf8');
    for (const layer of ['ic_launcher_background', 'ic_launcher_foreground', 'ic_launcher_monochrome']) {
      assert.match(xml, new RegExp('@drawable/' + layer));
      assert.ok(existsSync(join(res, 'drawable-nodpi', layer + '.png')), layer + ' layer exists');
    }
  }
  const ladder = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
  for (const [density, size] of Object.entries(ladder)) {
    for (const name of ['ic_launcher.png', 'ic_launcher_round.png']) {
      const png = readFileSync(join(res, 'mipmap-' + density, name));
      assert.equal(png.readUInt32BE(16), size, density + '/' + name + ' width');
      assert.equal(png.readUInt32BE(20), size, density + '/' + name + ' height');
    }
  }
});
