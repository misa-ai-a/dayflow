/**
 * One word repeated down the screen reads as one long chore.
 *
 * The kind stays exactly what the engine planned; only the name on the row
 * changes, cycling through the words a person would actually use for that work.
 * The same word never appears twice in a row.
 */
export const LABEL_POOLS = Object.freeze({
  study: ['Study', 'Practice', 'Revision', 'Recall', 'Doubt solving'],
  movement: ['Walk', 'Stretch', 'Move around'],
  recall: ['Recall', 'Revision'],
});

/**
 * Give consecutive same-kind blocks different names.
 * Blocks that are locked, meals, breaks or wind-down keep their own label.
 */
export function varyLabels(blocks = []) {
  const out = blocks.map((b) => ({ ...b }));
  const ordered = out.slice().sort((a, b) => (a.start || 0) - (b.start || 0));
  const lastByKind = new Map();
  const usedInRun = new Map();
  let previousKind = null;
  let previousLabel = null;
  for (const block of ordered) {
    // A run is consecutive in time: anything else in between ends it.
    if (block.kind !== previousKind) {
      lastByKind.delete(block.kind);
      usedInRun.delete(block.kind);
    }
    previousKind = block.kind;
    const pool = LABEL_POOLS[block.kind];
    if (!pool || block.locked) {
      lastByKind.delete(block.kind);
      usedInRun.delete(block.kind);
      // A row we leave alone ends the "same word twice in a row" check too.
      previousLabel = null;
      continue;
    }
    const last = lastByKind.get(block.kind);
    const index = usedInRun.get(block.kind) || 0;
    // The first block of a run keeps the name the engine gave it; after that
    // the run walks the pool, skipping whatever the row above already says.
    let label = block.label;
    if (last) {
      for (let step = 0; step < pool.length; step += 1) {
        const candidate = pool[(index + step) % pool.length];
        if (candidate !== last) { label = candidate; usedInRun.set(block.kind, (index + step + 1) % pool.length); break; }
      }
      if (label === last) label = pool.find((word) => word !== last) || label;
    } else {
      usedInRun.set(block.kind, (pool.indexOf(block.label) + 1) % pool.length);
    }
    // The same word must not appear on two rows in a row, whatever their kind:
    // a recall called "Revision" right under a revision reads as a duplicate.
    if (label === previousLabel && pool) {
      const alternative = pool.find((word) => word !== previousLabel);
      if (alternative) label = alternative;
    }
    block.label = label;
    previousLabel = label;
    lastByKind.set(block.kind, label);
  }
  return out;
}
