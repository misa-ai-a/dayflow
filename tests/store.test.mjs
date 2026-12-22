/** Storage port, revisions, conflicts, quota and backup validation. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStore, createMemoryBackend, createLocalStorageBackend, openStore,
  ConflictError, QuotaError, StoreError,
} from '../web/js/core/store.js';
import { validateBackup, migrateStarter, mergeBackups, emptyBackup, BACKUP_FORMAT, detectFormat } from '../web/js/core/backup.js';

function fakeStorage(limitBytes = Infinity) {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => {
      if (String(value).length > limitBytes) {
        const error = new Error('Quota exceeded');
        error.name = 'QuotaExceededError';
        throw error;
      }
      map.set(key, String(value));
    },
    removeItem: (key) => map.delete(key),
    get size() { return map.size; },
  };
}

test('store: a day round-trips with its revision', async () => {
  const store = createStore(createMemoryBackend());
  await store.init();
  const { revision } = await store.putDay({ date: '2026-12-21', blocks: [{ id: 'a', start: 420, end: 480, status: 'done' }] });
  assert.equal(revision, 1);
  const day = await store.getDay('2026-12-21');
  assert.equal(day.blocks.length, 1);
  assert.equal(day.blocks[0].status, 'done');
  assert.ok(day.updatedAt);
});

test('store: a stale revision is refused instead of overwriting another tab', async () => {
  const store = createStore(createMemoryBackend());
  await store.init();
  const first = await store.putDay({ date: '2026-12-21', blocks: [] });
  await assert.rejects(
    () => store.putDay({ date: '2026-12-21', blocks: [{ id: 'x' }] }, first.revision - 1),
    (error) => error instanceof ConflictError && error.code === 'CONFLICT',
  );
});

test('store: a full device raises a quota error, never a false "saved"', async () => {
  const store = createStore(createLocalStorageBackend(fakeStorage(200)));
  await store.init();
  await assert.rejects(
    () => store.putDay({ date: '2026-12-21', blocks: new Array(50).fill({ id: 'x', label: 'padding padding padding' }) }),
    (error) => error instanceof QuotaError,
  );
  const state = store.getState();
  assert.equal(state.status, 'unsaved');
});

test('store: corrupt local data is reported, not silently replaced', async () => {
  const storage = fakeStorage();
  storage.setItem('planora.store.v1', '{not json');
  const store = createStore(createLocalStorageBackend(storage));
  await assert.rejects(() => store.init(), (error) => error instanceof StoreError && error.code === 'CORRUPT');
});

test('store: openStore falls back when IndexedDB is blocked', async () => {
  const blocked = { open() { throw new Error('blocked by policy'); } };
  const opened = await openStore({ indexedDB: blocked, localStorage: fakeStorage() });
  assert.equal(opened.kind, 'localStorage');
  assert.match(opened.warning, /Local database unavailable/);
  const memoryOnly = await openStore({});
  assert.equal(memoryOnly.kind, 'memory');
  assert.match(memoryOnly.warning, /nothing will survive a restart/);
});

test('store: export and replace keep every collection', async () => {
  const store = createStore(createMemoryBackend());
  await store.init();
  await store.putDay({ date: '2026-12-21', blocks: [] });
  await store.putEvents([{ id: 'e1', date: '2026-12-21', taskKey: 'a', status: 'done' }]);
  await store.putHabits([{ id: 'h1', label: 'Reading' }]);
  await store.putProfile({ roles: ['student'] });
  await store.putPreferences({ theme: 'light' });
  const doc = await store.exportAll();
  assert.equal(doc.format, BACKUP_FORMAT);
  assert.equal(doc.collections.days.length, 1);
  assert.equal(doc.collections.events.length, 1);

  const other = createStore(createMemoryBackend());
  await other.init();
  await other.replaceAll(doc);
  assert.equal((await other.getDay('2026-12-21')).date, '2026-12-21');
  assert.equal((await other.getHabits()).length, 1);
  assert.deepEqual((await other.getProfile()).roles, ['student']);
  assert.equal((await other.getPreferences()).theme, 'light');
});

test('backup: invalid input is rejected before anything is written', () => {
  const notJsonShape = validateBackup({ hello: 'world' });
  assert.equal(notJsonShape.ok, false);
  assert.match(notJsonShape.errors[0], /not a Planora backup/);
  const badVersion = validateBackup({ format: BACKUP_FORMAT, version: 99, collections: {} });
  assert.equal(badVersion.ok, false);
  const badRange = validateBackup({
    format: BACKUP_FORMAT, version: 1,
    collections: { days: [{ date: '2026-12-21', blocks: [{ id: 'a', start: -5, end: 5000 }] }] },
  });
  assert.equal(badRange.ok, false);
  assert.ok(badRange.errors.some((e) => /out-of-range/.test(e)));
  const badRef = validateBackup({
    format: BACKUP_FORMAT, version: 1,
    collections: { habits: [{ id: 'h1' }], events: [{ id: 'e1', habitId: 'missing', status: 'done', date: '2026-12-21' }] },
  }, { strict: true });
  assert.equal(badRef.ok, false);
});

test('backup: duplicate keys and unknown fields are reported', () => {
  const result = validateBackup({
    format: BACKUP_FORMAT, version: 1, surprise: true,
    collections: { days: [{ date: '2026-12-21', blocks: [] }, { date: '2026-12-21', blocks: [] }] },
  });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => /Duplicate day/.test(e)));
  assert.ok(result.warnings.some((w) => /unknown top-level fields/i.test(w)));
});

test('backup: a starter export migrates with planned time marked unknown', () => {
  const raw = { v: 1, theme: 'dark', days: { '2026-12-20': { tasks: [{ label: 'Class 1', done: true }], habits: [{ label: 'Walk', done: false }], left: [] } } };
  assert.equal(detectFormat(raw), 'starter');
  const warnings = [];
  const migrated = migrateStarter(raw, warnings);
  const result = validateBackup(migrated);
  assert.equal(result.ok, true);
  assert.equal(result.counts.days, 1);
  assert.equal(result.counts.events, 2);
  const events = migrated.collections.events;
  assert.equal(events.find((e) => e.status === 'done').status, 'done');
  assert.equal(events.find((e) => e.status === 'unknown').status, 'unknown');
  assert.match(warnings[0], /Planned durations were not actual time/);
});

test('backup: merge keeps notes from both sides and never drops a day', () => {
  const a = emptyBackup('Asia/Kolkata');
  a.collections.days = [{ date: '2026-12-21', blocks: [{ id: 'a1', status: 'done' }], journal: 'first' }];
  a.collections.events = [{ id: 'e1', date: '2026-12-21', status: 'done' }];
  const b = emptyBackup('Asia/Kolkata');
  b.collections.days = [{ date: '2026-12-22', blocks: [{ id: 'b1' }] }];
  b.collections.events = [{ id: 'e2', date: '2026-12-22', status: 'partial' }];
  const merged = mergeBackups(a, b);
  assert.equal(merged.collections.days.length, 2);
  assert.equal(merged.collections.events.length, 2);
  assert.equal(merged.collections.days.find((d) => d.date === '2026-12-21').journal, 'first');
});
