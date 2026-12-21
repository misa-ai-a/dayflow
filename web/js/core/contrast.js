/**
 * WCAG contrast maths, so the palette is measured rather than eyeballed.
 * Used by tests/contrast.test.mjs and by the component gallery.
 */
export function hexToRgb(hex) {
  const value = String(hex).trim().replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  if (!/^[0-9a-f]{6}$/i.test(full)) throw new Error('Not a hex colour: ' + hex);
  return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16) };
}

export function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2.1 contrast ratio, 1..21. */
export function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const [light, dark] = a > b ? [a, b] : [b, a];
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

/** Blend a translucent colour over an opaque one (for accent-soft style fills). */
export function blend(hex, alpha, background) {
  const f = hexToRgb(hex);
  const b = hexToRgb(background);
  const mix = (x, y) => Math.round(x * alpha + y * (1 - alpha));
  return '#' + [mix(f.r, b.r), mix(f.g, b.g), mix(f.b, b.b)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

/**
 * Audit a token set. `pairs` name a foreground token, a background token and the
 * minimum ratio the pair must meet.
 */
export function auditPalette(tokens, pairs) {
  return pairs.map((pair) => {
    const fg = tokens[pair.fg];
    const bg = tokens[pair.bg];
    const ratio = contrastRatio(fg, bg);
    return { name: pair.name, fg: pair.fg, bg: pair.bg, ratio, min: pair.min, pass: ratio >= pair.min };
  });
}

/** The pairs the interface actually uses, with the ratio each one needs. */
export const UI_PAIRS = [
  { name: 'body text on page', fg: 'text', bg: 'bg', min: 4.5 },
  { name: 'body text on surface', fg: 'text', bg: 'surface', min: 4.5 },
  { name: 'secondary text on surface', fg: 'textMuted', bg: 'surface', min: 4.5 },
  { name: 'small labels on surface', fg: 'textDim', bg: 'surface', min: 4.5 },
  { name: 'primary button label', fg: 'accentInk', bg: 'accent', min: 4.5 },
  { name: 'link/accent on page', fg: 'accent', bg: 'bg', min: 3 },
  { name: 'link/accent on surface', fg: 'accent', bg: 'surface', min: 3 },
  { name: 'warning text on surface', fg: 'warn', bg: 'surface', min: 4.5 },
  { name: 'danger text on surface', fg: 'danger', bg: 'surface', min: 4.5 },
  { name: 'control border on surface', fg: 'lineStrong', bg: 'surface', min: 3 },
];

/** Flat token map for one theme, as the CSS uses it. */
export function paletteFromTokens(tokens, theme) {
  const set = tokens[theme];
  return {
    bg: set.background,
    surface: set.surface,
    text: set.text,
    textMuted: set.textMuted || set.text,
    textDim: set.textDim || set.textMuted || set.text,
    accent: set.accent,
    accentInk: set.accentInk || set.background,
    warn: set.warn || set.text,
    danger: set.danger || set.text,
    lineStrong: set.lineStrong || set.textDim || set.text,
  };
}
