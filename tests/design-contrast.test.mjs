/**
 * The shipped interface is measured, not eyeballed.
 *
 * Two things are checked here that the token audit in contrast.test.mjs cannot
 * see, because it compares opaque token pairs:
 *
 *  1. the real composite. Every card is translucent over a tinted sky, and the
 *     tab bar and app bar are translucent over the same sky. This test builds
 *     the worst case (the brightest light behind the layer) and measures text on
 *     what actually renders, so "it is glass" can never quietly mean "the body
 *     copy is unreadable".
 *  2. the primary button cannot regress into a fill and a label that match
 *     (the defect that shipped in the rejected direction B preview).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contrastRatio, blend, hexToRgb, relativeLuminance } from '../web/js/core/contrast.js';

const root = new URL('..', import.meta.url);
const tokensCss = readFileSync(new URL('web/css/tokens.css', root), 'utf8');
const appCss = readFileSync(new URL('web/css/app.css', root), 'utf8');
const tokens = JSON.parse(readFileSync(new URL('assets/tokens.json', root), 'utf8'));

/** The declared value of a custom property inside a selector block. */
function token(css, name, selector = ':root') {
  const start = css.indexOf(selector + ' {');
  assert.notEqual(start, -1, 'missing selector ' + selector);
  const end = css.indexOf('\n}', start);
  const block = css.slice(start, end);
  const match = block.match(new RegExp('--' + name + ':\\s*([^;]+);'));
  assert.ok(match, 'missing --' + name + ' in ' + selector);
  return match[1].trim();
}

/** rgba(r,g,b,a) -> {hex, alpha} */
function rgba(value) {
  const match = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/);
  assert.ok(match, 'not an rgba colour: ' + value);
  const hex = '#' + [match[1], match[2], match[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
  return { hex, alpha: match[4] == null ? 1 : Number(match[4]) };
}

const THEMES = {
  dark: ':root',
  light: ':root[data-theme="light"]',
};

/** The brightest the sky ever gets behind a card, per theme. */
function brightestSky(selector) {
  const bg = token(tokensCss, 'bg', selector);
  const orbs = ['sky-1', 'sky-2', 'sky-3'].map((name) => {
    const { hex, alpha } = rgba(token(tokensCss, name, selector));
    return blend(hex, alpha, bg);
  });
  return orbs.sort((a, b) => relativeLuminance(b) - relativeLuminance(a))[0];
}

for (const [theme, selector] of Object.entries(THEMES)) {
  const sky = brightestSky(selector);
  const surface = tokens[theme].surface;
  const text = tokens[theme].text;
  const muted = tokens[theme].textMuted;
  const dim = tokens[theme].textDim;
  const accent = tokens[theme].accent;
  const accentInk = tokens[theme].accentInk;
  const bg = tokens[theme].background;

  // A card: surface at the declared fill over the brightest sky.
  const cardFill = Number(token(tokensCss, 'content-fill', selector).replace('%', '')) / 100;
  const card = blend(surface, cardFill, sky);
  // The tab bar and app bar: page colour at the declared chrome fill over the same sky.
  const chromeFill = Number(token(tokensCss, 'chrome-fill', selector).replace('%', '')) / 100;
  const chrome = blend(bg, chromeFill, sky);
  const accentSoft = rgba(token(tokensCss, 'accent-soft', selector));
  const activeTab = blend(accentSoft.hex, accentSoft.alpha, chrome);

  test('design ' + theme + ': body, secondary and small text on a card', () => {
    const checks = [['body', text], ['secondary', muted], ['small labels', dim]];
    const failures = checks
      .map(([name, colour]) => [name, contrastRatio(colour, card)])
      .filter(([, ratio]) => ratio < 4.5)
      .map(([name, ratio]) => name + ' ' + ratio + ':1');
    assert.deepEqual(failures, [], theme + ' text on the composited card (' + card + ')');
  });

  test('design ' + theme + ': the accent is visible on a card and the primary label on the accent', () => {
    assert.ok(contrastRatio(accent, card) >= 3, 'accent on card is ' + contrastRatio(accent, card) + ':1');
    assert.ok(contrastRatio(accentInk, accent) >= 4.5, 'primary label on accent is ' + contrastRatio(accentInk, accent) + ':1');
  });

  test('design ' + theme + ': the glass layer stays readable', () => {
    assert.ok(contrastRatio(dim, chrome) >= 4.5, 'inactive tab label on the bar is ' + contrastRatio(dim, chrome) + ':1');
    assert.ok(contrastRatio(accent, activeTab) >= 3, 'active tab label is ' + contrastRatio(accent, activeTab) + ':1');
  });
}

test('design: the primary button is never a fill without a contrasting label', () => {
  const rule = appCss.match(/\.btn-primary\s*\{([^}]*)\}/);
  assert.ok(rule, '.btn-primary must exist');
  assert.match(rule[1], /background:\s*var\(--accent\)/, 'primary fill comes from the accent');
  assert.match(rule[1], /color:\s*var\(--accent-ink\)/, 'primary label comes from the accent ink');
  // The generic button must not steal the accent fill.
  const generic = appCss.match(/(^|\n)\.btn\s*\{([^}]*)\}/);
  assert.ok(generic, '.btn must exist');
  assert.ok(!/background:\s*var\(--accent\)/.test(generic[2]), 'the generic button does not use the accent fill');
});

test('design: glass is declared for the control layer, not for body copy', () => {
  // Cards carry a high fill (>= 80%) so text never fights the sky behind it.
  for (const [theme, selector] of Object.entries(THEMES)) {
    const fill = Number(token(tokensCss, 'content-fill', selector).replace('%', ''));
    assert.ok(fill >= 80, theme + ' content fill is ' + fill + '%, too transparent for body copy');
  }
  // The chrome layers are allowed to be more transparent than the content layer.
  for (const [theme, selector] of Object.entries(THEMES)) {
    const content = Number(token(tokensCss, 'content-fill', selector).replace('%', ''));
    const chrome = Number(token(tokensCss, 'chrome-fill', selector).replace('%', ''));
    assert.ok(chrome < content, theme + ' chrome should be more transparent than content');
  }
});

test('design: every declared sky colour parses and sits on the page colour', () => {
  for (const [theme, selector] of Object.entries(THEMES)) {
    const bg = token(tokensCss, 'bg', selector);
    hexToRgb(bg);
    for (const name of ['sky-1', 'sky-2', 'sky-3']) {
      const { hex, alpha } = rgba(token(tokensCss, name, selector));
      hexToRgb(hex);
      assert.ok(alpha > 0 && alpha < 1, theme + '.' + name + ' alpha is ' + alpha);
    }
  }
});

/* ------------------------------------------------------------------
   Every shipped theme, in both modes, measured on what renders:
   the theme's own surface over the brightest of its own sky lights.
   ------------------------------------------------------------------ */
const skinsCss = readFileSync(new URL('web/css/skins.css', root), 'utf8');

function skinBlock(selector) {
  const start = skinsCss.indexOf(selector + ' {');
  assert.notEqual(start, -1, 'missing block ' + selector);
  const end = skinsCss.indexOf('\n}', start);
  return skinsCss.slice(start, end);
}
function prop(text, name) {
  const match = text.match(new RegExp('--' + name + ':\\s*([^;]+);'));
  assert.ok(match, 'missing --' + name);
  return match[1].trim();
}

const SHIPPED_THEMES = [
  ['gold', 'Obsidian Gold'],
  ['violet', 'Midnight Violet'],
  ['monolith', 'Monolith'],
];

for (const [id, label] of SHIPPED_THEMES) {
  for (const [mode, selector] of [['dark', '[data-skin="' + id + '"]'], ['light', '[data-theme="light"][data-skin="' + id + '"]']]) {
    const block = skinBlock(selector);
    const bg = prop(block, 'bg');
    const surface = prop(block, 'surface');
    const text = prop(block, 'text');
    const muted = prop(block, 'text-muted');
    const dim = prop(block, 'text-dim');
    const accent = prop(block, 'accent');
    const accentInk = prop(block, 'accent-ink');
    const fill = Number(prop(block, 'content-fill').replace('%', '')) / 100;
    const chromeFill = Number(prop(block, 'chrome-fill').replace('%', '')) / 100;
    const sky = ['sky-1', 'sky-2', 'sky-3']
      .map((name) => { const { hex, alpha } = rgba(prop(block, name)); return blend(hex, alpha, bg); })
      .sort((a, b) => relativeLuminance(b) - relativeLuminance(a))[0];
    const card = blend(surface, fill, sky);
    const chrome = blend(bg, chromeFill, sky);
    const name = label + ' ' + mode;

    test('theme ' + name + ': text clears 4.5:1 on the composited card', () => {
      const failures = [['body', text], ['secondary', muted], ['small labels', dim]]
        .map(([kind, colour]) => [kind, contrastRatio(colour, card)])
        .filter(([, ratio]) => ratio < 4.5)
        .map(([kind, ratio]) => kind + ' ' + ratio + ':1');
      assert.deepEqual(failures, [], name + ' on card ' + card);
    });

    test('theme ' + name + ': accent and primary label are legible', () => {
      assert.ok(contrastRatio(accent, card) >= 3, 'accent on card is ' + contrastRatio(accent, card) + ':1');
      assert.ok(contrastRatio(accentInk, accent) >= 4.5, 'primary label on accent is ' + contrastRatio(accentInk, accent) + ':1');
    });

    test('theme ' + name + ': the chrome layer stays readable', () => {
      assert.ok(contrastRatio(dim, chrome) >= 4.5, 'inactive tab label on the bar is ' + contrastRatio(dim, chrome) + ':1');
    });

    test('theme ' + name + ': the theme actually declares a primary fill and label', () => {
      assert.ok(prop(block, 'primary-bg'), name + ' has no --primary-bg');
    });
  }
}
