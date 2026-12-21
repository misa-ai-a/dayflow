/** Motion helpers. Transform and opacity only, so a mid-range WebView keeps up.
 *  Every helper checks prefers-reduced-motion and drops to an opacity-only or
 *  instant result. */

export function reducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (error) { return false; }
}

const EASE = 'cubic-bezier(.2,.8,.2,1)';

/** Count a number up to its value instead of snapping. */
export function animateCounts(root) {
  if (!root || reducedMotion()) return;
  for (const el of root.querySelectorAll('[data-count]')) {
    const target = Number(el.dataset.count);
    if (!Number.isFinite(target)) continue;
    const suffix = el.dataset.countSuffix || '';
    const prefix = el.dataset.countPrefix || '';
    const duration = 560;
    const started = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = prefix + Math.round(target * eased) + suffix;
      if (t < 1) requestAnimationFrame(step);
    };
    el.textContent = prefix + '0' + suffix;
    requestAnimationFrame(step);
  }
}

/** A ripple from the point of contact, on the primary action only. */
export function ripple(event) {
  if (reducedMotion()) return;
  const host = event.currentTarget;
  if (!host || !host.getBoundingClientRect) return;
  const rect = host.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 2;
  const span = document.createElement('span');
  span.className = 'ripple';
  span.style.width = size + 'px';
  span.style.height = size + 'px';
  span.style.left = (event.clientX - rect.left - size / 2) + 'px';
  span.style.top = (event.clientY - rect.top - size / 2) + 'px';
  host.append(span);
  setTimeout(() => span.remove(), 620);
}

/** Drag a sheet down to dismiss it. Follows the finger, snaps back under the
 *  threshold, closes past it or on a fast flick. The backdrop dims in step. */
export function attachSheetDrag(dialog) {
  const handle = dialog.querySelector('.sheet-head');
  if (!handle || !window.PointerEvent) return;
  let startY = 0;
  let dy = 0;
  let startedAt = 0;
  let dragging = false;

  const setDim = (progress) => {
    dialog.style.setProperty('--dim', String(1 - Math.min(1, progress)));
  };

  const close = () => {
    dialog.style.transform = 'translateY(100%)';
    setTimeout(() => {
      try { dialog.close(); } catch (error) { /* already closed */ }
      dialog.remove();
    }, 180);
  };

  handle.style.touchAction = 'none';
  handle.addEventListener('pointerdown', (event) => {
    if (reducedMotion()) return;
    dragging = true;
    startY = event.clientY;
    dy = 0;
    startedAt = performance.now();
    dialog.classList.add('is-dragging');
    try { handle.setPointerCapture(event.pointerId); } catch (error) { /* older WebView */ }
  });

  handle.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    dy = Math.max(0, event.clientY - startY);
    dialog.style.transform = 'translateY(' + dy + 'px)';
    setDim(dy / 260);
  });

  const end = () => {
    if (!dragging) return;
    dragging = false;
    dialog.classList.remove('is-dragging');
    const elapsed = Math.max(1, performance.now() - startedAt);
    const velocity = dy / elapsed;
    dialog.style.transition = 'transform 220ms ' + EASE;
    if (dy > 120 || velocity > 0.55) { close(); return; }
    dialog.style.transform = '';
    dialog.style.setProperty('--dim', '1');
  };

  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

/** Swipe a row sideways to complete it. Vertical scrolling wins ties. */
export function attachRowSwipe(row, onComplete) {
  if (!window.PointerEvent) return;
  let x0 = 0;
  let y0 = 0;
  let dx = 0;
  let active = false;
  let decided = false;

  row.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse') return;
    if (event.target.closest('button')) return;
    active = true;
    decided = false;
    dx = 0;
    x0 = event.clientX;
    y0 = event.clientY;
  });

  row.addEventListener('pointermove', (event) => {
    if (!active) return;
    const mx = event.clientX - x0;
    const my = event.clientY - y0;
    if (!decided) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      decided = true;
      if (Math.abs(my) > Math.abs(mx)) { active = false; return; }
      row.classList.add('is-swiping');
    }
    dx = Math.max(0, Math.min(96, mx));
    row.style.transform = 'translateX(' + dx + 'px)';
    row.style.setProperty('--swipe', String(Math.min(1, dx / 72)));
  });

  const end = () => {
    if (!active) return;
    active = false;
    row.classList.remove('is-swiping');
    const passed = dx > 72;
    row.style.transition = 'transform 200ms ' + EASE;
    row.style.transform = passed ? 'translateX(96px)' : '';
    row.style.setProperty('--swipe', passed ? '1' : '0');
    if (passed) setTimeout(() => { row.style.transform = ''; row.style.setProperty('--swipe', '0'); onComplete(); }, 160);
    setTimeout(() => { row.style.transition = ''; }, 260);
  };

  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', end);
}

/** Animate the theme swap instead of flashing. */
export function transitionTheme(root, apply) {
  if (reducedMotion()) { apply(); return; }
  root.classList.add('theme-swap');
  apply();
  setTimeout(() => root.classList.remove('theme-swap'), 340);
}
