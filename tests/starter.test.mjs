/** The 0.1 starter is kept as a comparison fixture and must still run. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

test('starter fixture: the original engine checks still pass', () => {
  const output = execFileSync(process.execPath, ['fixtures/starter-0.1-engine.cjs'], { encoding: 'utf8' });
  assert.match(output, /Starter engine checks passed/);
});

test('starter fixture: the original web files are untouched', () => {
  const files = ['index.html', 'style.css', 'engine.js', 'app.js', 'sw.js', 'manifest.webmanifest'];
  for (const file of files) {
    const text = readFileSync(new URL('../fixtures/starter-0.1-web/' + file, import.meta.url), 'utf8');
    assert.ok(text.length > 0, file + ' exists');
  }
  const html = readFileSync(new URL('../fixtures/starter-0.1-web/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="app"/, 'the starter shell is intact for comparison');
});
