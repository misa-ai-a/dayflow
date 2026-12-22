const DENSITY_VARIANTS = Object.freeze(['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']);
const ADAPTIVE_VARIANT = 'anydpi-v26';

/** Parse resource headers and their following config/value lines from `aapt2 dump resources`. */
export function parseAapt2ResourceDump(text) {
  const entries = [];
  let current = null;
  for (const line of String(text).split(/\r?\n/)) {
    const header = line.match(/^\s*resource\s+(0x[0-9a-f]+)\s+(?:[^\s:]+:)?([A-Za-z0-9_]+\/[A-Za-z0-9_]+)(?:\s|$)/i);
    if (header) {
      current = {
        id: Number.parseInt(header[1], 16) >>> 0,
        name: header[2],
        configs: new Set(),
        values: new Map(),
        lines: [line],
      };
      entries.push(current);
      continue;
    }
    if (!current) continue;
    current.lines.push(line);
    const config = line.match(/^\s*\(([^)]*)\)\s+(.*)$/);
    if (config) {
      const name = config[1] || 'default';
      current.configs.add(name);
      current.values.set(name, config[2]);
    }
  }
  return entries;
}

export function launcherResourceCoverage(entries) {
  const definitions = [
    { name: 'mipmap/ic_launcher', densityConfigs: DENSITY_VARIANTS, adaptive: true },
    { name: 'mipmap/ic_launcher_round', densityConfigs: DENSITY_VARIANTS, adaptive: true },
    { name: 'drawable/ic_launcher_foreground' },
    { name: 'drawable/ic_launcher_background' },
    { name: 'drawable/ic_launcher_monochrome' },
    { name: 'drawable/ic_stat_planora' },
  ];
  return definitions.map((definition) => {
    const matches = entries.filter((entry) => entry.name === definition.name);
    const configs = [...new Set(matches.flatMap((entry) => [...entry.configs]))].sort();
    const values = Object.fromEntries(matches.flatMap((entry) => [...entry.values.entries()]));
    const missingDensities = (definition.densityConfigs || []).filter((config) => !configs.includes(config));
    return {
      ...definition,
      exists: matches.length > 0,
      ids: [...new Set(matches.map((entry) => entry.id))],
      configs,
      values,
      missingDensities,
      hasAdaptive: definition.adaptive ? configs.includes(ADAPTIVE_VARIANT) : undefined,
    };
  });
}

export function resolveResourceId(entries, rawId) {
  let id;
  if (typeof rawId === 'number' && Number.isFinite(rawId)) id = rawId >>> 0;
  else if (typeof rawId === 'string' && /^0x[0-9a-f]+$/i.test(rawId)) id = Number.parseInt(rawId, 16) >>> 0;
  else if (typeof rawId === 'string' && /^\d+$/.test(rawId)) id = Number.parseInt(rawId, 10) >>> 0;
  else return null;
  return entries.find((entry) => entry.id === id)?.name ?? null;
}
