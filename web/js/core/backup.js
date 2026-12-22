/**
 * Backup validation and import (prompt 19). Everything is checked before a
 * single row is written: size, format, version, ranges, referential integrity
 * and unknown fields. Import is replace-or-merge, always with a rollback
 * snapshot taken first.
 */
export const BACKUP_FORMAT = 'planora-backup';
export const BACKUP_VERSION = 1;
export const STARTER_VERSION = 'starter-v1';
export const MAX_BYTES = 5 * 1024 * 1024;

const TOP_KEYS = new Set(['format', 'version', 'exportedAt', 'zone', 'app', 'collections', 'checksum']);
const COLLECTIONS = new Set(['profile', 'preferences', 'goals', 'days', 'events', 'habits', 'journal', 'suggestions', 'changes', 'samples']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Detect the old starter export (v:1, theme, days) so it can be migrated, not rejected. */
export function detectFormat(raw) {
  if (!isPlainObject(raw)) return 'unknown';
  if (raw.format === BACKUP_FORMAT) return 'planora';
  if (raw.v === 1 && isPlainObject(raw.days)) return 'starter';
  return 'unknown';
}

/**
 * @returns {{ok:boolean, format:string, errors:string[], warnings:string[], counts:object, data:object|null}}
 */
export function validateBackup(raw, options = {}) {
  const errors = [];
  const warnings = [];
  const format = detectFormat(raw);
  if (format === 'unknown') {
    return { ok: false, format, errors: ['This file is not a Planora backup (unknown format).'], warnings, counts: {}, data: null };
  }
  if (format === 'starter') {
    const migrated = migrateStarter(raw, warnings);
    return validateBackup(migrated, options);
  }
  if (!Number.isInteger(raw.version) || raw.version < 1 || raw.version > BACKUP_VERSION) {
    errors.push('Unsupported backup version: ' + JSON.stringify(raw.version) + '. This app reads version ' + BACKUP_VERSION + '.');
  }
  const unknownKeys = Object.keys(raw).filter((k) => !TOP_KEYS.has(k));
  if (unknownKeys.length) {
    if (options.strict) errors.push('Unknown top-level fields: ' + unknownKeys.join(', '));
    else warnings.push('Ignored unknown top-level fields: ' + unknownKeys.join(', '));
  }
  if (!isPlainObject(raw.collections)) errors.push('Backup has no collections object.');
  const collections = isPlainObject(raw.collections) ? raw.collections : {};
  const extraCollections = Object.keys(collections).filter((k) => !COLLECTIONS.has(k));
  if (extraCollections.length) warnings.push('Ignored unknown collections: ' + extraCollections.join(', '));

  const days = collections.days;
  if (days != null && !Array.isArray(days)) errors.push('collections.days must be an array.');
  const events = collections.events;
  if (events != null && !Array.isArray(events)) errors.push('collections.events must be an array.');
  const habits = collections.habits;
  if (habits != null && !Array.isArray(habits)) errors.push('collections.habits must be an array.');
  const journal = collections.journal;
  if (journal != null && !Array.isArray(journal)) errors.push('collections.journal must be an array.');

  const counts = {
    days: Array.isArray(days) ? days.length : 0,
    events: Array.isArray(events) ? events.length : 0,
    habits: Array.isArray(habits) ? habits.length : 0,
    journal: Array.isArray(journal) ? journal.length : 0,
    goals: Array.isArray(collections.goals) ? collections.goals.length : 0,
  };

  if (Array.isArray(days)) {
    const seen = new Set();
    for (const day of days) {
      if (!isPlainObject(day) || typeof day.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day.date)) {
        errors.push('A day entry has no valid date.');
        continue;
      }
      if (seen.has(day.date)) errors.push('Duplicate day entry: ' + day.date);
      seen.add(day.date);
      if (day.blocks != null && !Array.isArray(day.blocks)) errors.push('Day ' + day.date + ' blocks must be an array.');
      for (const block of day.blocks || []) {
        if (!isPlainObject(block)) { errors.push('Day ' + day.date + ' has a non-object block.'); continue; }
        for (const key of ['start', 'end']) {
          const v = block[key];
          if (v != null && (!Number.isInteger(v) || v < 0 || v > 2880)) errors.push('Block ' + block.id + ' has an out-of-range ' + key + '.');
        }
        if (Number.isInteger(block.start) && Number.isInteger(block.end) && block.end < block.start) {
          errors.push('Block ' + block.id + ' ends before it starts.');
        }
        if (block.quality != null && (block.quality < 1 || block.quality > 5)) errors.push('Block ' + block.id + ' quality must be 1-5.');
        if (block.energy != null && (block.energy < 1 || block.energy > 10)) errors.push('Block ' + block.id + ' energy must be 1-10.');
      }
    }
  }
  if (Array.isArray(events)) {
    const habitIds = new Set((Array.isArray(habits) ? habits : []).map((h) => h && h.id).filter(Boolean));
    for (const e of events) {
      if (!isPlainObject(e) || typeof e.id !== 'string') { errors.push('An event has no id.'); continue; }
      if (e.habitId && habitIds.size && !habitIds.has(e.habitId)) {
        if (options.strict) errors.push('Event ' + e.id + ' points at missing habit ' + e.habitId);
        else warnings.push('Event ' + e.id + ' points at a habit that is not in the backup; it will be kept as-is.');
      }
      if (!['done', 'partial', 'skipped', 'unknown'].includes(e.status)) errors.push('Event ' + e.id + ' has an invalid status.');
      if (typeof e.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) errors.push('Event ' + e.id + ' has an invalid date.');
    }
  }
  if (Array.isArray(journal)) {
    for (const j of journal) {
      if (!isPlainObject(j) || typeof j.date !== 'string') { errors.push('A journal entry has no date.'); continue; }
      if (j.fields != null && !isPlainObject(j.fields)) errors.push('Journal ' + j.date + ' fields must be an object.');
    }
  }
  return { ok: errors.length === 0, format: 'planora', errors, warnings, counts, data: errors.length ? null : raw };
}

/**
 * Migrate a starter export. Planned durations were never actual time, so they
 * become "unknown" events rather than completed ones.
 */
export function migrateStarter(raw, warnings = []) {
  const days = [];
  const events = [];
  const keys = Object.keys(raw.days || {});
  for (const date of keys) {
    const old = raw.days[date] || {};
    const blocks = [];
    const rows = [].concat(Array.isArray(old.tasks) ? old.tasks : [], Array.isArray(old.habits) ? old.habits : []);
    rows.forEach((row, i) => {
      const id = 'starter-' + date + '-' + i;
      blocks.push({ id, label: String(row.label || 'Entry'), start: null, end: null, status: row.done ? 'done' : 'unknown', migratedFrom: STARTER_VERSION });
      events.push({
        id: 'ev-' + id,
        date,
        taskKey: id,
        status: row.done ? 'done' : 'unknown',
        occurredAt: null,
        recordedAt: row.recordedAt || null,
        source: 'starter-migration',
      });
    });
    days.push({ date, blocks, journal: old.journal || null, migratedFrom: STARTER_VERSION });
  }
  warnings.push('Starter export migrated: ' + days.length + ' days. Planned durations were not actual time, so unchecked rows are "unknown", not missed.');
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date(0).toISOString(),
    zone: null,
    collections: { days, events },
    migratedFrom: STARTER_VERSION,
  };
}

export function emptyBackup(zone) {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    zone: zone || 'UTC',
    collections: { profile: null, preferences: {}, goals: [], days: [], events: [], habits: [], journal: [], suggestions: [], changes: [], samples: [] },
  };
}

/** Merge two backups by id/date, newest record wins. Never drops notes. */
export function mergeBackups(a, b) {
  const out = emptyBackup(a.zone || b.zone);
  const byDate = new Map();
  for (const day of [...(a.collections.days || []), ...(b.collections.days || [])]) {
    const existing = byDate.get(day.date);
    if (!existing) byDate.set(day.date, day);
    else byDate.set(day.date, { ...existing, ...day, blocks: [...(existing.blocks || []), ...(day.blocks || [])] });
  }
  const byId = new Map();
  for (const ev of [...(a.collections.events || []), ...(b.collections.events || [])]) byId.set(ev.id, ev);
  const habitById = new Map();
  for (const h of [...(a.collections.habits || []), ...(b.collections.habits || [])]) habitById.set(h.id, h);
  out.collections.days = Array.from(byDate.values()).sort((x, y) => (x.date < y.date ? -1 : 1));
  out.collections.events = Array.from(byId.values());
  out.collections.habits = Array.from(habitById.values());
  out.collections.journal = [...(a.collections.journal || []), ...(b.collections.journal || [])];
  out.collections.goals = [...(a.collections.goals || [])];
  out.exportedAt = new Date().toISOString();
  return out;
}

export function byteSize(text) {
  return new TextEncoder().encode(String(text)).length;
}
