/** Semantic components: Surface, Button, Chip, TimeField, Sheet, TimelineRow, Meter, Alert, UndoToast. */
import { h } from './dom.js';
import { icon } from './icons.js';
import { ripple, attachSheetDrag, attachRowSwipe } from './motion.js';
import { T, labelFor, currentLocale } from '../core/i18n.js';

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

/** Screen header: the one place a view names itself. */
export function PageHeader(title, options = {}) {
  const head = h('header', { class: 'page-head' });
  const left = h('div');
  if (options.kicker) left.append(h('span', { class: 'page-kicker', text: options.kicker }));
  left.append(h('h1', { class: 'page-title', text: title }));
  head.append(left);
  if (options.aside) head.append(h('span', { class: 'page-aside', text: options.aside }));
  return head;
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
  if (options.kind === 'primary') button.addEventListener('pointerdown', ripple);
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
    class: 'chip' + (options.selected ? ' is-selected' : '') + (options.tone ? ' chip-' + options.tone : '') + (options.disabled ? ' is-off' : ''),
    type: 'button',
    role: options.role || 'button',
    'aria-pressed': options.selected ? 'true' : 'false',
    disabled: options.disabled ? true : undefined,
  }, label);
  if (options.onClick && !options.disabled) chip.addEventListener('click', options.onClick);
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
  const valueNode = options.suffix
    ? h('div', { class: 'field-input-wrap' }, input, h('span', { class: 'field-suffix', text: options.suffix }))
    : input;
  return h('div', { class: 'field' }, h('label', { for: id, class: 'field-label', text: label }), valueNode, options.hint ? h('p', { class: 'field-hint', text: options.hint }) : null);
}

export function NumberField(label, value, onChange, options = {}) {
  const id = 'nf-' + Math.random().toString(36).slice(2, 8);
  const input = h('input', {
    id, type: 'number', class: 'input', value: value == null ? '' : value,
    min: options.min, max: options.max, step: options.step || 1, inputmode: options.inputmode || 'numeric',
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
  const valueNode = options.suffix
    ? h('div', { class: 'field-input-wrap' }, input, h('span', { class: 'field-suffix', text: options.suffix }))
    : input;
  return h('div', { class: 'field' }, h('label', { for: id, class: 'field-label', text: label }), valueNode, options.hint ? h('p', { class: 'field-hint', text: options.hint }) : null);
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
  const valueNode = options.suffix
    ? h('div', { class: 'field-input-wrap' }, input, h('span', { class: 'field-suffix', text: options.suffix }))
    : input;
  return h('div', { class: 'field' }, h('label', { for: id, class: 'field-label', text: label }), valueNode, options.hint ? h('p', { class: 'field-hint', text: options.hint }) : null);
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

/**
 * A yes/no question asked inside the app. The WebView shell does not always
 * answer window.confirm, and a silent "no" would make Replace and Erase look
 * broken, so the question lives in a sheet with its own buttons.
 */
export function confirmSheet(title, body, confirmLabel, onConfirm, options = {}) {
  const sheet = Sheet(title, h('div', {},
    h('p', { class: 'small muted', text: body }),
    h('div', { class: 'row-flex' },
      Button(confirmLabel, async () => {
        sheet.close();
        sheet.remove();
        await onConfirm();
      }, { kind: options.kind || 'danger' }),
      Button(options.cancelLabel || T('ui.noGoBack'), () => {
        sheet.close();
        sheet.remove();
      }, { kind: 'ghost' }))));
  return sheet;
}

export function Sheet(title, body, options = {}) {
  const dialog = h('dialog', { class: 'sheet', 'aria-label': title, tabindex: '-1' });
  const head = h('div', { class: 'sheet-head' }, h('h2', { class: 'sheet-title', text: title }));
  const close = h('button', { class: 'btn btn-ghost btn-small', type: 'button', 'aria-label': options.closeLabel || T('common.close') }, '✕');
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
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
    // Focus the dialog, not a control: an outline on the close button reads as a
    // double frame around an icon. Tab still lands on Close first.
    if (typeof dialog.focus === 'function') dialog.focus({ preventScroll: true });
  } else dialog.setAttribute('open', '');
  attachSheetDrag(dialog);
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
  // Block names are data the engine matches on; they are translated only for
  // drawing, so the plan keeps its identity in either language.
  const name = labelFor(block.label, currentLocale());
  const time = block.startLabel || '';
  const end = block.endLabel || '';
  const status = block.status || 'unknown';
  const running = Boolean(block.timer && block.timer.startedAt);
  const row = h('article', {
    class: 'row row-' + status + (block.locked ? ' row-lock' : '') + (running ? ' row-running' : '') + (block.past ? ' row-past' : ''),
    'aria-label': (time ? time + ' ' : '') + name,
  });
  const timeEl = h('div', { class: 'row-time' }, h('strong', { text: time || '--:--' }), h('span', { class: 'muted', text: end || '' }));
  const main = h('div', { class: 'row-main' });
  const title = h('div', { class: 'row-title' }, h('span', { text: name }));
  if (block.locked) title.append(h('span', { class: 'tag', text: labels.locked }));
  if (block.past && labels.past) title.append(h('span', { class: 'tag tag-past', text: labels.past }));
  if (block.late && labels.late) title.append(h('span', { class: 'tag tag-late', text: labels.late }));
  main.append(title);
  const meta = [];
  if (block.minutes) meta.push(labels.minutes(block.minutes));
  if (block.reason) meta.push(labels.reason(block.reason));
  if (running && handlers.elapsedLabel) meta.push(handlers.elapsedLabel(block));
  if (block.checklist && block.checklist.length) meta.push(block.checklist.filter((c) => c.done).length + '/' + block.checklist.length);
  if (block.reps && block.reps.length) meta.push(block.reps.length + ' reps');
  if (meta.length) main.append(h('p', { class: 'row-meta', text: meta.join(' · ') }));

  // One control per row: a check that reads as a check, not a button that
  // shouts. Everything else lives behind the row menu.
  const endCol = h('div', { class: 'row-end' });
  if (handlers.onMark && !block.locked) {
    const check = h('button', {
      class: 'row-check',
      type: 'button',
      'aria-pressed': status === 'done' ? 'true' : 'false',
      'aria-label': (running ? (labels.stop || 'Stop') : labels.done) + ': ' + name,
    });
    check.innerHTML = icon(running ? 'stop' : 'check');
    check.addEventListener('click', () => {
      if (running) { if (handlers.onStop) handlers.onStop(block); return; }
      handlers.onMark('done');
    });
    endCol.append(check);
    const secondary = [];
    secondary.push([labels.partial, () => handlers.onMark('partial')]);
    secondary.push([labels.skip, () => handlers.onMark('skipped')]);
    if (!running && handlers.onStart && status !== 'done') secondary.push([labels.start || 'Start timer', () => handlers.onStart(block)]);
    if (handlers.onAddRep) secondary.push(['Add a rep', () => handlers.onAddRep(block)]);
    if (handlers.onChecklist) secondary.push(['Checklist', () => handlers.onChecklist(block)]);
    if (handlers.onMove) secondary.push([labels.move, () => handlers.onMove(block)]);
    if (handlers.onSplit) secondary.push([labels.split, () => handlers.onSplit(block)]);
    if (handlers.onRemove) secondary.push([labels.remove, () => handlers.onRemove(block)]);
    endCol.append(RowMenu(block, secondary, labels));
  }
  row.append(timeEl, main, endCol);
  if (handlers.onMark && !block.locked && status !== 'done') {
    attachRowSwipe(row, () => handlers.onMark('done'));
  }
  return row;
}

/** Overflow menu: secondary row actions live behind one button. */
export function RowMenu(block, items, labels) {
  const wrap = h('div', { class: 'row-menu' });
  const trigger = h('button', {
    class: 'btn btn-ghost btn-small btn-icon', type: 'button',
    'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': (labels.more || 'More actions') + ': ' + block.label,
  });
  trigger.innerHTML = icon('more');
  let menu = null;
  const close = () => {
    if (!menu) return;
    menu.remove();
    menu = null;
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', outside, true);
  };
  const outside = (event) => {
    if (menu && !menu.contains(event.target) && !trigger.contains(event.target)) close();
  };
  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    if (menu) { close(); return; }
    menu = h('div', { class: 'menu', role: 'menu' });
    for (const [label, action] of items) {
      const item = h('button', { type: 'button', role: 'menuitem', text: label });
      item.addEventListener('click', () => { close(); action(); });
      menu.append(item);
    }
    // The menu belongs to the whole screen, not to the card it sits in: inside
    // the card it was clipped by the next card and its items could not be
    // tapped. Fixed position, placed from the trigger, flipped when the room
    // below is not enough.
    document.body.append(menu);
    const rect = trigger.getBoundingClientRect();
    menu.style.position = 'fixed';
    menu.style.left = 'auto';
    menu.style.right = Math.max(8, window.innerWidth - rect.right) + 'px';
    const height = menu.offsetHeight || 0;
    const below = window.innerHeight - rect.bottom - 8;
    if (height && below < height) {
      menu.style.top = Math.max(8, rect.top - height - 6) + 'px';
      menu.classList.add('menu-up');
    } else {
      menu.style.top = rect.bottom + 6 + 'px';
    }
    trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', outside, true);
    window.addEventListener('scroll', close, { once: true, passive: true });
    window.addEventListener('resize', close, { once: true });
  });
  trigger.addEventListener('keydown', (event) => { if (event.key === 'Escape') close(); });
  wrap.append(trigger);
  return wrap;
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
  const number = h('strong', { text: percent == null ? '—' : Math.round(value * 100) + '%' });
  if (percent != null) {
    number.dataset.count = String(Math.round(value * 100));
    number.dataset.countSuffix = '%';
  }
  const wrap = h('div', { class: 'ring-wrap' }, svg, h('div', { class: 'ring-label' }, number, sublabel ? h('span', { class: 'muted', text: sublabel }) : null));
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
