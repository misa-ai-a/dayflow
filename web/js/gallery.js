/**
 * Component gallery: every semantic component in every theme and surface, plus
 * the measured contrast for each text pair. Opened at /gallery.html; not part
 * of the five-tab app, but shipped so the design system can be inspected
 * without reading CSS.
 */
import { h, clear } from './ui/dom.js';
import { Surface, Button, Chip, TimeField, NumberField, TextField, SelectField, Sheet, TimelineRow, Meter, Alert, EmptyState, ProgressRing } from './ui/components.js';
import { contrastRatio, paletteFromTokens, UI_PAIRS } from './core/contrast.js';
import tokens from './data/tokens.js';

const view = document.getElementById('view');
const switches = document.getElementById('switches');
const state = { theme: 'dark', surface: 'glass' };

function renderSwitches() {
  clear(switches);
  for (const theme of ['dark', 'light', 'system']) switches.append(Chip(theme, { selected: state.theme === theme, onClick: () => { state.theme = theme; render(); } }));
  for (const surface of ['glass', 'flat', 'soft']) switches.append(Chip(surface, { selected: state.surface === surface, onClick: () => { state.surface = surface; render(); } }));
}

function render() {
  document.documentElement.dataset.theme = state.theme;
  document.documentElement.dataset.surface = state.surface;
  renderSwitches();
  clear(view);

  const intro = Surface('Component gallery');
  intro.append(h('p', { class: 'muted', text: 'Every component below is the real one the app renders, not a copy. Theme: ' + state.theme + ', surface: ' + state.surface + '.' }));
  view.append(intro);

  const buttons = Surface('Button');
  const row = h('div', { class: 'row-flex' });
  row.append(Button('Primary', () => {}, { kind: 'primary' }));
  row.append(Button('Default', () => {}));
  row.append(Button('Ghost', () => {}, { kind: 'ghost' }));
  row.append(Button('Danger', () => {}, { kind: 'danger' }));
  row.append(Button('Disabled', () => {}, { disabled: true }));
  row.append(Button('Busy', () => {}, { busy: true }));
  row.append(Button('Small', () => {}, { small: true, kind: 'ghost' }));
  buttons.append(row);
  view.append(buttons);

  const chips = Surface('Chip');
  const chipRow = h('div', { class: 'row-flex' });
  chipRow.append(Chip('Selected', { selected: true }), Chip('Default', {}), Chip('Warning', { tone: 'warn' }));
  chips.append(chipRow);
  view.append(chips);

  const fields = Surface('Fields');
  const grid = h('div', { class: 'form-grid' });
  grid.append(TimeField('Time', '07:00', () => {}));
  grid.append(NumberField('Number', 540, () => {}, { min: 240, max: 720, step: 15, hint: 'minutes' }));
  grid.append(TextField('Text', 'Best moment', () => {}));
  grid.append(SelectField('Select', 'a', [{ value: 'a', label: 'Option A' }, { value: 'b', label: 'Option B' }], () => {}));
  fields.append(grid);
  view.append(fields);

  const labels = { done: 'Done', partial: 'Partly', skip: 'Skip', locked: 'Fixed', minutes: (m) => m + 'm', reason: (r) => r, move: 'Move', split: 'Split', remove: 'Remove' };
  const timeline = Surface('TimelineRow');
  timeline.append(TimelineRow({ id: 'a', label: 'Class 1 - Physics', start: 735, end: 855, minutes: 120, status: 'unknown', startLabel: '12:15', endLabel: '14:15' }, { onMark: () => {}, onMove: () => {} }, labels));
  timeline.append(TimelineRow({ id: 'b', label: 'Recall - Physics', start: 855, end: 860, minutes: 5, status: 'done', startLabel: '14:15', endLabel: '14:20' }, { onMark: () => {} }, labels));
  view.append(timeline);

  const meters = Surface('Meter and ring');
  meters.append(Meter({ value: 0.73, label: 'Coverage' }));
  meters.append(Meter({ value: 0.12, label: 'Partly done', tone: 'warn' }));
  meters.append(ProgressRing(0.78, 'Completion', '32 of 41 known'));
  view.append(meters);

  const alerts = Surface('Alert');
  alerts.append(Alert('info', 'Recovery day: only rest and essentials are planned.'));
  alerts.append(Alert('warn', 'Skipped three times. Move it or make it smaller?'));
  alerts.append(Alert('error', 'Storage is full. Export a backup.'));
  view.append(alerts);

  const empty = Surface('Empty state');
  empty.append(EmptyState('No plan for this date yet.', Button('Build my plan', () => {}, { small: true, kind: 'primary' })));
  view.append(empty);

  const sheetButton = Surface('Sheet');
  sheetButton.append(Button('Open a sheet', () => {
    const body = h('div', { class: 'stack' });
    body.append(h('p', { text: 'Sheets hold forms and explanations. Escape or the close button dismisses them.' }));
    body.append(Button('Close', () => document.querySelector('dialog.sheet')?.close(), { kind: 'primary' }));
    Sheet('Example sheet', body);
  }, { kind: 'ghost' }));
  view.append(sheetButton);

  const contrast = Surface('Measured contrast', { aside: state.theme });
  const table = h('table', { class: 'data' });
  table.append(h('thead', {}, h('tr', {}, h('th', { scope: 'col', text: 'Pair' }), h('th', { scope: 'col', text: 'Ratio' }), h('th', { scope: 'col', text: 'Minimum' }))));
  const body = h('tbody');
  const palette = paletteFromTokens(tokens, state.theme === 'system' ? 'dark' : state.theme);
  for (const pair of UI_PAIRS) {
    const ratio = contrastRatio(palette[pair.fg], palette[pair.bg]);
    body.append(h('tr', {}, h('td', { text: pair.name }), h('td', { text: ratio + ':1 ' + (ratio >= pair.min ? 'pass' : 'FAIL') }), h('td', { text: pair.min + ':1' })));
  }
  table.append(body);
  contrast.append(table);
  view.append(contrast);
}

render();
