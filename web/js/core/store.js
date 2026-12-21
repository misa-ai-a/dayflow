/**
 * Storage port (docs/DATA.md). One narrow adapter interface, three backends:
 *   memory      - tests and the last-resort fallback
 *   localStorage- synchronous, used when IndexedDB is blocked
 *   indexeddb   - the real store: one object store per collection, every write
 *                 in a single transaction so a plan and its events land together
 *
 * The UI never writes storage directly: it calls the Store, which owns
 * revisions, conflict detection and the saved / unsaved / error state.
 */
export const STORES = ['meta', 'days', 'events', 'habits', 'journal', 'goals', 'samples', 'suggestions', 'changes', 'preferences', 'profile'];
export const SCHEMA_VERSION = 1;
export const DOC_VERSION = 1;

export class StoreError extends Error {
  constructor(code, message, detail) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
    this.detail = detail || null;
  }
}

export class ConflictError extends StoreError {
  constructor(message, detail) {
    super('CONFLICT', message, detail);
    this.name = 'ConflictError';
  }
}

export class QuotaError extends StoreError {
  constructor(message, detail) {
    super('QUOTA', message, detail);
    this.name = 'QuotaError';
  }
}

/** In-memory backend: a Map per collection. Used by tests and as last resort. */
export function createMemoryBackend() {
  const data = new Map(STORES.map((s) => [s, new Map()]));
  return {
    kind: 'memory',
    async init() { return { blocked: false }; },
    async get(store, key) { const m = data.get(store); return m ? m.get(key) ?? null : null; },
    async all(store) { const m = data.get(store); return m ? Array.from(m.values()) : []; },
    async batch(ops) {
      for (const op of ops) {
        const m = data.get(op.store);
        if (!m) throw new StoreError('BAD_STORE', 'Unknown store ' + op.store);
        if (op.type === 'delete') m.delete(op.key);
        else m.set(op.key, op.value);
      }
    },
    async clear() { for (const m of data.values()) m.clear(); },
  };
}

/** localStorage backend: one JSON document, still atomic at the call boundary. */
export function createLocalStorageBackend(storage, key = 'dayflow.store.v1') {
  if (!storage) throw new Error('createLocalStorageBackend needs a Storage-like object');
  const read = () => {
    const raw = storage.getItem(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (error) {
      throw new StoreError('CORRUPT', 'Saved data could not be read. Export or erase it from Settings.', String(error));
    }
  };
  const write = (doc) => {
    try {
      storage.setItem(key, JSON.stringify(doc));
    } catch (error) {
      const quota = error && (error.name === 'QuotaExceededError' || error.code === 22 || error.code === 1014);
      throw quota ? new QuotaError('This device is out of storage space. Export a backup, then remove old days.', String(error))
        : new StoreError('WRITE_FAILED', 'Could not save on this device. Your last change is still on screen.', String(error));
    }
  };
  const ensure = () => {
    let doc = read();
    if (!doc) {
      doc = { version: DOC_VERSION, stores: {} };
      write(doc);
    }
    if (!doc.stores) doc.stores = {};
    for (const s of STORES) if (!doc.stores[s]) doc.stores[s] = {};
    return doc;
  };
  return {
    kind: 'localStorage',
    async init() { ensure(); return { blocked: false }; },
    async get(store, key) { const doc = ensure(); const row = doc.stores[store][key]; return row ?? null; },
    async all(store) { const doc = ensure(); return Object.values(doc.stores[store] || {}); },
    async batch(ops) {
      const doc = ensure();
      for (const op of ops) {
        if (!doc.stores[op.store]) doc.stores[op.store] = {};
        if (op.type === 'delete') delete doc.stores[op.store][op.key];
        else doc.stores[op.store][op.key] = op.value;
      }
      write(doc);
    },
    async clear() { write({ version: DOC_VERSION, stores: {} }); ensure(); },
  };
}

/** IndexedDB backend. Fails closed with a clear code when the browser blocks it. */
export function createIndexedDbBackend(factory, name = 'dayflow') {
  if (!factory) throw new Error('createIndexedDbBackend needs indexedDB');
  let dbPromise = null;
  const open = () => {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      let request;
      try {
        request = factory.open(name, SCHEMA_VERSION);
      } catch (error) {
        reject(new StoreError('BLOCKED', 'Private browsing or a browser setting is blocking local storage.', String(error)));
        return;
      }
      request.onupgradeneeded = (event) => {
        const db = request.result;
        for (const store of STORES) {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
        }
        // Idempotent migration marker: safe to run again on an existing database.
        const meta = request.transaction.objectStore('meta');
        meta.put({ key: 'schema', version: SCHEMA_VERSION, migratedAt: new Date().toISOString() }, 'schema');
        if (event.oldVersion && event.oldVersion < SCHEMA_VERSION) {
          meta.put({ key: 'migration', from: event.oldVersion, to: SCHEMA_VERSION }, 'migration-log');
        }
      };
      request.onblocked = () => reject(new StoreError('BLOCKED_UPGRADE', 'Another tab has an older version of DAYFLOW open. Close it and reload.'));
      request.onerror = () => reject(new StoreError('OPEN_FAILED', 'Local database could not be opened.', request.error && request.error.message));
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        resolve(db);
      };
    });
    return dbPromise;
  };
  const withTimeout = (promise, ms, code, message) => Promise.race([
    promise,
    new Promise((resolve, reject) => setTimeout(() => reject(new StoreError(code, message)), ms)),
  ]);
  const tx = async (stores, mode, run) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(stores, mode);
      const results = {};
      transaction.oncomplete = () => resolve(results);
      transaction.onerror = () => {
        const err = transaction.error;
        const quota = err && err.name === 'QuotaExceededError';
        reject(quota ? new QuotaError('Storage is full. Export a backup, then remove old days.', err && err.message)
          : new StoreError('WRITE_FAILED', 'The change could not be saved.', err && err.message));
      };
      transaction.onabort = () => reject(new StoreError('ABORTED', 'The change was rolled back to keep data consistent.'));
      run(transaction, results);
    });
  };
  const request = (req, results, key) => {
    req.onsuccess = () => { results[key] = req.result; };
  };
  return {
    kind: 'indexeddb',
    async init() { await withTimeout(open(), 2500, 'TIMEOUT', 'Local database did not open in time.'); return { blocked: false }; },
    async get(store, key) {
      const results = await tx([store], 'readonly', (transaction, out) => {
        request(transaction.objectStore(store).get(key), out, 'value');
      });
      return results.value ?? null;
    },
    async all(store) {
      const results = await tx([store], 'readonly', (transaction, out) => {
        request(transaction.objectStore(store).getAll(), out, 'values');
      });
      return results.values || [];
    },
    async batch(ops) {
      const stores = Array.from(new Set(ops.map((o) => o.store)));
      await tx(stores, 'readwrite', (transaction) => {
        for (const op of ops) {
          const objectStore = transaction.objectStore(op.store);
          if (op.type === 'delete') objectStore.delete(op.key);
          else objectStore.put(op.value, op.key);
        }
      });
    },
    async clear() {
      await tx(STORES, 'readwrite', (transaction) => {
        for (const store of STORES) transaction.objectStore(store).clear();
      });
    },
  };
}

/**
 * High-level store. Every mutation bumps a revision and is written with the
 * expected revision as a guard, so two tabs cannot silently clobber each other.
 */
export function createStore(backend, options = {}) {
  const listeners = new Set();
  let state = { status: 'idle', message: null, revision: 0, error: null };
  const emit = (patch) => {
    state = { ...state, ...patch };
    for (const fn of listeners) fn(state);
  };
  const on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

  const guardedWrite = async (ops, expectedRevision) => {
    const meta = (await backend.get('meta', 'revision')) || { value: 0 };
    if (expectedRevision != null && meta.value !== expectedRevision) {
      throw new ConflictError('Another tab saved a change first. Reload to see it, then repeat your edit.', { expected: expectedRevision, actual: meta.value });
    }
    const next = { value: (meta.value || 0) + 1, at: new Date().toISOString() };
    emit({ status: 'saving' });
    try {
      await backend.batch([...ops, { store: 'meta', type: 'put', key: 'revision', value: next }]);
      emit({ status: 'saved', revision: next.value, message: null, error: null });
      return next.value;
    } catch (error) {
      emit({ status: 'unsaved', error: error.code || 'WRITE_FAILED', message: error.message });
      throw error;
    }
  };

  return {
    backendKind: backend.kind,
    on,
    getState: () => state,
    async init() {
      const result = await backend.init();
      const meta = (await backend.get('meta', 'revision')) || { value: 0 };
      emit({ status: 'ready', revision: meta.value });
      return result;
    },
    async revision() {
      const meta = (await backend.get('meta', 'revision')) || { value: 0 };
      return meta.value;
    },
    async getDay(date) { return backend.get('days', date); },
    async listDays() { return (await backend.all('days')).sort((a, b) => (a.date < b.date ? -1 : 1)); },
    async putDay(day, expectedRevision) {
      if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day.date || '')) throw new StoreError('BAD_DAY', 'A day needs a valid date.');
      const record = { ...day, updatedAt: new Date().toISOString() };
      const revision = await guardedWrite([{ store: 'days', type: 'put', key: day.date, value: record }], expectedRevision);
      return { day: record, revision };
    },
    async getEvents() { return backend.all('events'); },
    async putEvents(events, expectedRevision) {
      const ops = events.map((e) => ({ store: 'events', type: 'put', key: e.id, value: e }));
      const revision = await guardedWrite(ops, expectedRevision);
      return { count: events.length, revision };
    },
    async getHabits() { return backend.all('habits'); },
    async putHabits(habits, expectedRevision) {
      const revision = await guardedWrite(habits.map((h) => ({ store: 'habits', type: 'put', key: h.id, value: h })), expectedRevision);
      return { revision };
    },
    async getJournal(date) { return backend.get('journal', date); },
    async putJournal(entry, expectedRevision) {
      const revision = await guardedWrite([{ store: 'journal', type: 'put', key: entry.date, value: { ...entry, updatedAt: new Date().toISOString() } }], expectedRevision);
      return { revision };
    },
    async getPreferences() { return (await backend.get('preferences', 'app')) || null; },
    async putPreferences(preferences, expectedRevision) {
      const revision = await guardedWrite([{ store: 'preferences', type: 'put', key: 'app', value: preferences }], expectedRevision);
      return { revision };
    },
    async getProfile() { return backend.get('profile', 'me'); },
    async putProfile(profile, expectedRevision) {
      const revision = await guardedWrite([{ store: 'profile', type: 'put', key: 'me', value: profile }], expectedRevision);
      return { revision };
    },
    async getGoals() { return backend.all('goals'); },
    async putGoals(goals, expectedRevision) {
      const revision = await guardedWrite(goals.map((g) => ({ store: 'goals', type: 'put', key: g.id, value: g })), expectedRevision);
      return { revision };
    },
    async putSamples(samples, expectedRevision) {
      const revision = await guardedWrite(samples.map((s) => ({ store: 'samples', type: 'put', key: s.id, value: s })), expectedRevision);
      return { revision };
    },
    async getSamples() { return backend.all('samples'); },
    async putSuggestions(suggestions, expectedRevision) {
      const revision = await guardedWrite(suggestions.map((s) => ({ store: 'suggestions', type: 'put', key: s.id, value: s })), expectedRevision);
      return { revision };
    },
    async getSuggestions() { return backend.all('suggestions'); },
    async putChanges(changes, expectedRevision) {
      const revision = await guardedWrite(changes.map((c) => ({ store: 'changes', type: 'put', key: c.id, value: c })), expectedRevision);
      return { revision };
    },
    async getChanges() { return backend.all('changes'); },
    async exportAll() {
      const doc = { format: 'dayflow-backup', version: DOC_VERSION, exportedAt: new Date().toISOString(), zone: options.zone || 'UTC', collections: {} };
      for (const store of STORES) {
        if (store === 'meta') continue;
        doc.collections[store] = await backend.all(store);
      }
      doc.collections.days = doc.collections.days.sort((a, b) => (a.date < b.date ? -1 : 1));
      return doc;
    },
    async replaceAll(doc) {
      await backend.clear();
      const ops = [];
      for (const [store, rows] of Object.entries(doc.collections || {})) {
        if (store === 'meta' || !STORES.includes(store)) continue;
        for (const row of rows || []) {
          const key = store === 'profile' ? 'me' : store === 'preferences' ? 'app' : (row.date || row.id || 'app');
          ops.push({ store, type: 'put', key, value: row });
        }
      }
      const revision = await guardedWrite(ops, null);
      return { rows: ops.length, revision };
    },
    async eraseAll() {
      await backend.clear();
      emit({ status: 'ready', revision: 0, message: null });
      return true;
    },
  };
}

/**
 * Pick the best available backend. Returns {store, kind, warning}.
 * Never throws: a blocked database degrades to a visible temporary mode.
 */
export async function openStore(env = {}) {
  const { indexedDB: idb, localStorage: ls } = env;
  const warnings = [];
  if (idb) {
    try {
      const backend = createIndexedDbBackend(idb);
      const store = createStore(backend);
      await store.init();
      return { store, kind: 'indexeddb', warning: null };
    } catch (error) {
      warnings.push('Local database unavailable (' + (error.code || error.name) + '); using simpler storage.');
    }
  }
  if (ls) {
    try {
      const backend = createLocalStorageBackend(ls);
      const store = createStore(backend);
      await store.init();
      return { store, kind: 'localStorage', warning: warnings.join(' ') || null };
    } catch (error) {
      warnings.push('Browser storage refused: ' + (error.message || error));
    }
  }
  const store = createStore(createMemoryBackend());
  await store.init();
  return { store, kind: 'memory', warning: warnings.concat(['This device could not save to storage, so nothing will survive a restart. Export a backup before you close the app.']).join(' ') };
}
