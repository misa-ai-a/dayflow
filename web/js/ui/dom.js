/** Minimal DOM helpers. No framework, no build step, works from file:// too. */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'text') el.textContent = value;
      else if (key === 'html') el.innerHTML = value;
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
      else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key === 'role' || key === 'aria-live' || key === 'aria-label' || key === 'aria-checked' || key === 'aria-selected' || key === 'aria-current' || key === 'aria-valuenow' || key === 'aria-valuemin' || key === 'aria-valuemax' || key === 'tabindex' || key === 'for' || key === 'id' || key === 'type' || key === 'value' || key === 'min' || key === 'max' || key === 'step' || key === 'placeholder' || key === 'name' || key === 'href' || key === 'download' || key === 'checked' || key === 'disabled' || key === 'readonly' || key === 'rows' || key === 'colspan' || key === 'scope' || key === 'lang' || key === 'title' || key === 'accept' || key === 'multiple' || key === 'autocomplete' || key === 'inputmode') el.setAttribute(key, value === true ? '' : value);
      else el.setAttribute(key, value);
    }
  }
  for (const child of children.flat(4)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

export function pct(value) {
  if (value == null || Number.isNaN(value)) return null;
  return Math.round(value * 100);
}

export function byId(id) {
  return document.getElementById(id);
}
