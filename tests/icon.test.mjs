/** The icon bridge wrapper: no bridge means no section, and no lies. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { iconState, setIcon, iconBridge, ICON_VARIANTS } from '../web/js/core/icon.js';

const withBridge = (impl) => { globalThis.window = { PlanoraIcon: impl }; };

test('icon: no bridge on the web, so nothing to offer', () => {
  globalThis.window = {};
  assert.equal(iconBridge(), null);
  const state = iconState();
  assert.equal(state.available, false);
  assert.deepEqual(state.variants, []);
  assert.equal(setIcon('dawn').ok, false);
});

test('icon: the phone lists its own variants', () => {
  withBridge({ variants: () => JSON.stringify(['default', 'dawn', 'night']), current: () => 'dawn', set: () => '{}' });
  const state = iconState();
  assert.equal(state.available, true);
  assert.equal(state.current, 'dawn');
  assert.deepEqual(state.variants, ['default', 'dawn', 'night']);
});

test('icon: a phone that reports nothing falls back to the shipped list', () => {
  withBridge({ variants: () => null, current: () => null, set: () => '{}' });
  const state = iconState();
  assert.deepEqual(state.variants, ICON_VARIANTS.slice());
  assert.equal(state.current, ICON_VARIANTS[0]);
});

test('icon: a switch reports what is really in force', () => {
  withBridge({ variants: () => '["default","dawn"]', current: () => 'default', set: (key) => JSON.stringify({ ok: true, current: key }) });
  const result = setIcon('dawn');
  assert.equal(result.ok, true);
  assert.equal(result.current, 'dawn');
});

test('icon: a refused switch is reported, never assumed', () => {
  withBridge({ variants: () => '["default"]', current: () => 'default', set: () => JSON.stringify({ ok: false, error: 'unknown-variant' }) });
  const result = setIcon('nope');
  assert.equal(result.ok, false);
  assert.equal(result.error, 'unknown-variant');
  assert.equal(result.current, null);
});
