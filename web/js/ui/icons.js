/** Inline SVG icon set. Stroke icons, currentColor, 24px grid. */
const svg = (body, extra = '') => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + extra + '>' + body + '</svg>';

export const ICONS = {
  home: svg('<path d="M4 11.2 12 4l8 7.2"/><path d="M6.5 10.4V20h11v-9.6"/><path d="M10 20v-5h4v5"/>'),
  plan: svg('<rect x="3.5" y="5" width="17" height="15" rx="3.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/><path d="M8 14h4M8 17h7"/>'),
  habits: svg('<path d="M4.5 12.5 9 17l10.5-10"/><path d="M4.5 6.5 6 8l3-3"/>'),
  progress: svg('<path d="M4 20V11M9.5 20V6M15 20v-6.5M20.5 20V9"/><path d="M2.5 20h19"/>'),
  journal: svg('<path d="M6.2 3.5h10.6a1.7 1.7 0 0 1 1.7 1.7v13.6a1.7 1.7 0 0 1-1.7 1.7H6.2A1.7 1.7 0 0 1 4.5 18.8V5.2a1.7 1.7 0 0 1 1.7-1.7z"/><path d="M8.6 8h6.8M8.6 11.6h6.8M8.6 15.2h4"/>'),
  settings: svg('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M4.4 7.6l2 1.2M17.6 15.2l2 1.2M4.4 16.4l2-1.2M17.6 8.8l2-1.2"/>'),
  check: svg('<path d="M4.5 12.5 9.5 17.5 19.5 6.5"/>'),
  more: svg('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>'),
  play: svg('<path d="M7.5 5.5v13l11-6.5z"/>'),
  stop: svg('<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>'),
  clock: svg('<circle cx="12" cy="12" r="8.2"/><path d="M12 7.5V12l3 2"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  trash: svg('<path d="M4.5 7h15M9.5 7V5h5v2M6.5 7l1 12h9l1-12"/>'),
  emoji: svg('<circle cx="12" cy="12" r="8.2"/><path d="M8.5 14.5c1 1.2 2.2 1.8 3.5 1.8s2.5-.6 3.5-1.8"/><circle cx="9" cy="10" r="0.9" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="0.9" fill="currentColor" stroke="none"/>'),
  list: svg('<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/>'),
  repeat: svg('<path d="M4 9a5 5 0 0 1 5-5h8"/><path d="M17 1.5 20.5 4 17 6.5"/><path d="M20 15a5 5 0 0 1-5 5H7"/><path d="M7 22.5 3.5 20 7 17.5"/>'),
  spark: svg('<path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18l-1.8-5.4L4.5 10.8 10.2 9z"/>'),
  'chevron-left': svg('<path d="M14.5 5.5 8 12l6.5 6.5"/>'),
  'chevron-right': svg('<path d="M9.5 5.5 16 12l-6.5 6.5"/>'),
  moon: svg('<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>'),
};

/** Icon markup for a name, or an empty string. */
export function icon(name) {
  return ICONS[name] || '';
}
