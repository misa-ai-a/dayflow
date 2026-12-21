/**
 * Contrast is measured, not eyeballed: WCAG 2.1 ratios for every colour pair
 * the interface actually renders, in both themes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrastRatio, auditPalette, paletteFromTokens, UI_PAIRS, blend } from '../web/js/core/contrast.js';

const tokens = JSON.parse(readFileSync(new URL('../assets/tokens.json', import.meta.url), 'utf8'));

for (const theme of ['dark', 'light']) {
  test('contrast: every text pair passes in the ' + theme + ' theme', () => {
    const palette = paletteFromTokens(tokens, theme);
    const results = auditPalette(palette, UI_PAIRS);
    const failures = results.filter((r) => !r.pass).map((r) => r.name + ' ' + r.ratio + ':1 (needs ' + r.min + ':1)');
    assert.deepEqual(failures, [], theme + ' theme failures');
  });
}

test('contrast: the maths matches known reference values', () => {
  assert.equal(contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(contrastRatio('#ffffff', '#ffffff'), 1);
  assert.equal(contrastRatio('#777777', '#ffffff'), 4.48);
});

test('contrast: translucent fills keep text readable', () => {
  // The selected chip is accent on an accent-tinted surface; the label must
  // still clear 4.5:1 against the blended fill.
  for (const theme of ['dark', 'light']) {
    const palette = paletteFromTokens(tokens, theme);
    const fill = blend(palette.accent, 0.16, palette.surface);
    const ratio = contrastRatio(palette.text, fill);
    assert.ok(ratio >= 4.5, theme + ' selected chip text is ' + ratio + ':1');
  }
});

test('contrast: the CSS carries the same colours the audit measured', () => {
  const css = readFileSync(new URL('../web/css/tokens.css', import.meta.url), 'utf8').toLowerCase();
  for (const theme of ['dark', 'light']) {
    for (const [key, value] of Object.entries(tokens[theme])) {
      assert.ok(css.includes(value.toLowerCase()), theme + '.' + key + ' (' + value + ') is missing from tokens.css');
    }
  }
});
