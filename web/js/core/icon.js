/**
 * Launcher icon. The phone owns the icon; the page only asks for a different
 * one. Contract: docs/ICON-BRIDGE.md.
 *
 *   window.PlanoraIcon = {
 *     variants() -> JSON string [{ key }],
 *     current() -> 'default',
 *     set(key) -> { ok: true, current: 'dawn' } | { ok: false, error: '...' }
 *   }
 *
 * No bridge (browser) means no icon section at all: a web page cannot change a
 * launcher icon, and nothing is faked.
 */

/** The variants this build ships, in the order the settings list shows them. */
export const ICON_VARIANTS = Object.freeze(['default', 'dawn', 'night']);

export function iconBridge() {
  const bridge = typeof window !== 'undefined' ? window.PlanoraIcon : null;
  return bridge && typeof bridge.set === 'function' ? bridge : null;
}

/** What the phone says, or nothing at all. */
export function iconState() {
  const bridge = iconBridge();
  if (!bridge) return { available: false, current: null, variants: [] };
  try {
    const raw = typeof bridge.variants === 'function' ? bridge.variants() : null;
    const parsed = raw ? JSON.parse(raw) : null;
    const list = Array.isArray(parsed) && parsed.length
      ? parsed.map((item) => (typeof item === 'string' ? item : item && item.key)).filter(Boolean)
      : ICON_VARIANTS.slice();
    const current = typeof bridge.current === 'function' ? bridge.current() : null;
    return { available: true, current: current || list[0], variants: list };
  } catch (error) {
    return { available: false, current: null, variants: [] };
  }
}

/** Ask the phone to switch. Returns the variant that is really in force. */
export function setIcon(key) {
  const bridge = iconBridge();
  if (!bridge) return { ok: false, error: 'no-bridge', current: null };
  try {
    const result = bridge.set(key);
    const parsed = typeof result === 'string' ? JSON.parse(result) : (result || {});
    return {
      ok: parsed.ok === true,
      error: parsed.error || null,
      current: parsed.current || (parsed.ok === true ? key : null),
    };
  } catch (error) {
    return { ok: false, error: String(error && error.message || error), current: null };
  }
}
