/** Semantic components: Surface, Button, Chip, TimeField, Sheet, TimelineRow, Meter, Alert, UndoToast. */
import { h } from './dom.js';

export function Surface(title, options = {}) {
  const section = h('section', { class: 'surface' + (options.className ? ' ' + options.className : ''), 'aria-label': title || undefined });
  if (title) {
    const head = h('div', { class: 'surface-head' });
    head.append(h('h2', { class: 'surface-title', text: title }));
    if (options.aside) head.append(h('span', { class: 'surface-aside', text: options.aside }));
    section.append(head);
  }
  if (options.subtitle) section.append(h('p', { class: 'muted', text: options.subtitle }));
  return section;
}

export function Button(label, onClick, options = {}) {
  const classes = ['btn'];
  if (options.kind) classes.push('btn-' + options.kind);
  if (options.small) classes.push('btn-small');
  if (options.block) classes.push('btn-block');
  const button = h('button', {
    class: classes.join(' '),
    type: 'button',
    disabled: options.disabled === true || options.busy === true,
    'aria-busy': options.busy ? 'true' : undefined,
    'aria-label': options.ariaLabel || undefined,
    title: options.title || undefined,
  }, options.busy ? label + '…' : label);
  if (onClick) button.addEventListener('click', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await onClick(event);
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
  return button;
}

export function Chip(label, options = {}) {
  const chip = h('button', {
    class: 'chip' + (options.selected ? ' is-selected' : '') + (options.tone ? ' chip-' + options.tone : ''),
    type: 'button',
    role: options.role || 'button',
    'aria-pressed': options.selected ? 'true' : 'false',
  }, label);
  if (options.onClick) chip.addEventListener('click', options.onClick);
  return chip;
}

export function TimeField(label, value, onChange, options = {}) {
  const id = 'tf-' + Math.random().toString(36).slice(2, 8);
  const input = h('input', { id, type: 'time', value: value || '', step: 300, class: 'input' });
  if (onChange) {
    const commit = () => {
      const raw = input.value;
      if (!/^\d{2}:\d{2}$/.test(raw)) {
        input.setAttribute('aria-invalid', 'true');
        return;
      }
      input.removeAttribute('aria-invalid');
      onChange(raw);
    };
    input.addEventListener('change', commit);
    input.addEventListener('blur', commit);
  }
  return h('div', { class: 'field' }, h('label', { for: id, class: 'field-label', text: label }), input, options.hint ? h('p', { class: 'field-hint', text: options.hint }) : null);
}

export function NumberField(label, value, onChange, options = {}) {
  const id = 'nf-' + Math.random().toString(36).slice(2, 8);
  const input = h('input', {
    id, type: 'number', class: 'input', value: value == null ? '' : value,
    min: options.min, max: options.max, step: options.step || 1, inputmode: 'numeric',
  });
  if (onChange) {
    const commit = () => {
      if (input.value === '') { onChange(null); return; }
      const num = Number(input.value);
      if (Number.isNaN(num)) return;
      if (options.min != null && num < options.min) { input.value = options.min; }
      if (options.max != null && num > options.max) { input.value = options.max; }
      onChange(Number(input.value));
    };
    input.addEventListener('change', commit);
  }
  return h('div', { class: 'field' }, h('label', { for: id, class: 'field-label', text: label }), input, options.hint ? h('p', { class: 'field-hint', text: options.hint }) : null);
}

export function TextField(label, value, onChange, options = {}) {
  const id = 'tx-' + Math.random().toString(36).slice(2, 8);
  const input = h(options.multiline ? 'textarea' : 'input', {
    id, class: 'input', value: value || '', rows: options.rows || 2,
    placeholder: options.placeholder || '', type: options.type || undefined,
    autocomplete: options.autocomplete || 'off',
  });
  if (onChange) {
    input.addEventListener('change', () => onChange(input.value));
    if (options.live) input.addEventListener('input', () => onChange(input.value));
  }
  return h('div', { class: 'field' }, h('label', { for: id, class: 'field-label', text: label }), input, options.hint ? h('p', { class: 'field-hint', text: options.hint }) : null);
}

export function SelectField(label, value, options, onChange) {
  const id = 'sf-' + Math.random().toString(36).slice(2, 8);
  const select = h('select', { id, class: 'input' });
  for (const option of options) {
    const opt = h('option', { value: option.value, text: option.label });
    if (String(option.value) === String(value)) opt.selected = true;
    select.append(opt);
  }
  select.addEventListener('change', () => onChange(select.value));
  return h('div', { class: 'field' }, h('label', { for: id, class: 'field-label', text: label }), select);
}

export function Sheet(title, body, options = {}) {
  const dialog = h('dialog', { class: 'sheet', 'aria-label': title });
  const head = h('div', { class: 'sheet-head' }, h('h2', { class: 'sheet-title', text: title }));
  const close = h('button', { class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': options.closeLabel || 'Close' }, '✕');
  head.append(close);
  const content = h('div', { class: 'sheet-body' });
  content.append(body);
  dialog.append(head, content);
  close.addEventListener('click', () => {
    dialog.close();
    dialog.remove();
    if (options.onClose) options.onClose();
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close.click();
  });
  document.getElementById('sheet-host').append(dialog);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  return dialog;
}

export function Meter(options) {
  const percent = options.value == null ? null : Math.max(0, Math.min(100, Math.round(options.value * 100)));
  const bar = h('div', {
    class: 'meter' + (options.tone ? ' meter-' + options.tone : ''),
    role: 'progressbar',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    'aria-valuenow': percent == null ? '0' : String(percent),
    'aria-label': options.label || 'Progress',
  });
  bar.append(h('div', { class: 'meter-fill', style: { width: (percent == null ? 0 : percent) + '%' } }));
  const wrap = h('div', { class: 'meter-wrap' });
  if (options.label) {
    const showValue = options.showValue !== false;
    wrap.append(h('div', { class: 'meter-label' }, h('span', { text: options.label }), showValue ? h('span', { class: 'meter-value', text: percent == null ? '—' : percent + '%' }) : null));
  }
  wrap.append(bar);
  if (options.hint) wrap.append(h('p', { class: 'field-hint', text: options.hint }));
  return wrap;
}

export function Alert(kind, message, action) {
  const alert = h('div', { class: 'alert alert-' + kind, role: kind === 'error' ? 'alert' : 'status' });
  alert.append(h('p', { class: 'alert-text', text: message }));
  if (action) alert.append(action);
  return alert;
}

export function TimelineRow(block, handlers, labels) {
  const time = block.startLabel || '';
  const end = block.endLabel || '';
  const status = block.status || 'unknown';
  const row = h('article', { class: 'row row-' + status + (block.locked ? ' is-locked' : ''), 'aria-label': (time ? time + ' ' : '') + block.label });
  const timeEl = h('div', { class: 'row-time' }, h('strong', { text: time || '--:--' }), h('span', { class: 'muted', text: end ? '–' + end : '' }));
  const main = h('div', { class: 'row-main' });
  main.append(h('div', { class: 'row-title' }, h('span', { text: block.label }), block.locked ? h('span', { class: 'tag', text: labels.locked }) : null));
  const meta = [];
  if (block.minutes) meta.push(labels.minutes(block.minutes));
  if (block.reason) meta.push(labels.reason(block.reason));
  if (block.source === 'manual') meta.push(labels.manual || 'added');
  if (meta.length) main.append(h('p', { class: 'row-meta', text: meta.join(' · ') }));
  const actions = h('div', { class: 'row-actions' });
  if (handlers.onMark) {
    actions.append(Button(labels.done, () => handlers.onMark('done'), { small: true, kind: status === 'done' ? 'primary' : 'ghost', ariaLabel: labels.done + ': ' + block.label }));
    actions.append(Button(labels.partial, () => handlers.onMark('partial'), { small: true, kind: status === 'partial' ? 'primary' : 'ghost', ariaLabel: labels.partial + ': ' + block.label }));
    actions.append(Button(labels.skip, () => handlers.onMark('skipped'), { small: true, kind: 'ghost', ariaLabel: labels.skip + ': ' + block.label }));
  }
  if (handlers.onMove) actions.append(Button(labels.move, () => handlers.onMove(block), { small: true, kind: 'ghost' }));
  if (handlers.onSplit) actions.append(Button(labels.split, () => handlers.onSplit(block), { small: true, kind: 'ghost' }));
  if (handlers.onRemove) actions.append(Button(labels.remove, () => handlers.onRemove(block), { small: true, kind: 'ghost' }));
  main.append(actions);
  row.append(timeEl, main);
  return row;
}

export function ProgressRing(percent, label, sublabel) {
  const value = percent == null ? 0 : Math.max(0, Math.min(1, percent));
  const size = 88;
  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size);
  svg.setAttribute('class', 'ring');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label + ' ' + Math.round(value * 100) + '%');
  const track = document.createElementNS(svgNS, 'circle');
  track.setAttribute('cx', size / 2); track.setAttribute('cy', size / 2); track.setAttribute('r', radius);
  track.setAttribute('class', 'ring-track'); track.setAttribute('fill', 'none'); track.setAttribute('stroke-width', stroke);
  const fill = document.createElementNS(svgNS, 'circle');
  fill.setAttribute('cx', size / 2); fill.setAttribute('cy', size / 2); fill.setAttribute('r', radius);
  fill.setAttribute('class', 'ring-fill'); fill.setAttribute('fill', 'none'); fill.setAttribute('stroke-width', stroke);
  fill.setAttribute('stroke-dasharray', String(circumference));
  fill.setAttribute('stroke-dashoffset', String(circumference * (1 - value)));
  fill.setAttribute('transform', 'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')');
  svg.append(track, fill);
  const wrap = h('div', { class: 'ring-wrap' }, svg, h('div', { class: 'ring-label' }, h('strong', { text: percent == null ? '—' : Math.round(value * 100) + '%' }), sublabel ? h('span', { class: 'muted', text: sublabel }) : null));
  return wrap;
}

export function EmptyState(message, action) {
  const box = h('div', { class: 'empty' }, h('p', { text: message }));
  if (action) box.append(action);
  return box;
}

export function ToastHost(toast, onAction) {
  const host = h('div', { class: 'toast' + (toast ? ' is-open' : ''), role: 'status', 'aria-live': 'polite' });
  if (toast) {
    host.append(h('span', { class: 'toast-text', text: toast.message }));
    if (toast.action && toast.actionLabel) {
      host.append(Button(toast.actionLabel, async () => { await toast.action(); onAction(); }, { small: true, kind: 'ghost' }));
    }
    host.append(Button('✕', onAction, { small: true, kind: 'ghost', ariaLabel: 'Dismiss' }));
  }
  return host;
}
