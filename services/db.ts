import { deleteDB, openDB, type DBSchema, type IDBPDatabase, type StoreNames } from 'idb';
import type { Recording } from '../types';
import type { LocalRecall, LocalWord, MetaEntry, OwnerStore, SessionState, Table } from '../sync/types';
import type { Owner } from '../account/types';

// One IndexedDB database per owner. "hue-db" is this browser signed out, as it always was, so the
// sessions people already have there keep working. Each account gets "hue-db:<userId>". An account
// never opens the signed-out database or another account's.

interface HueDB extends DBSchema {
  recordings: { key: string; value: Recording; indexes: { 'by-date': string } };
  syncStates: { key: string; value: SessionState };
  words: { key: string; value: LocalWord };
  recalls: { key: string; value: LocalRecall };
  meta: { key: string; value: MetaEntry };
}

const SIGNED_OUT_DB = 'hue-db';
const VERSION = 2;

export const dbNameFor = (owner: Owner) => (owner === null ? SIGNED_OUT_DB : `${SIGNED_OUT_DB}:${owner}`);

const open = new Map<string, Promise<IDBPDatabase<HueDB>>>();

const blockedListeners = new Set<() => void>();
/** Another tab with an older Hue has the database open, so the upgrade waits until it closes. */
export const onDatabaseBlocked = (listener: () => void) => {
  blockedListeners.add(listener);
  return () => { blockedListeners.delete(listener); };
};

const openOwnerDb = (name: string) => {
  let db = open.get(name);
  if (!db) {
    db = openDB<HueDB>(name, VERSION, {
      upgrade(database, oldVersion) {
        // Version 1 is the store every existing browser has. It is kept as is.
        if (oldVersion < 1) {
          const recordings = database.createObjectStore('recordings', { keyPath: 'id' });
          recordings.createIndex('by-date', 'date');
        }
        if (oldVersion < 2) {
          database.createObjectStore('syncStates', { keyPath: 'id' });
          database.createObjectStore('words', { keyPath: 'key' });
          database.createObjectStore('recalls', { keyPath: 'key' });
          database.createObjectStore('meta', { keyPath: 'key' });
        }
      },
      blocked() { blockedListeners.forEach(listener => listener()); },
      // Another tab wants to delete or upgrade this database: let it.
      blocking() {
        void db?.then(database => database.close());
        open.delete(name);
      },
      terminated() { open.delete(name); },
    });
    open.set(name, db);
    db.catch(() => open.delete(name));
  }
  return db;
};

const idbTable = <N extends StoreNames<HueDB>>(name: string, storeName: N): Table<HueDB[N]['value']> => ({
  all: async () => (await openOwnerDb(name)).getAll(storeName),
  put: async items => {
    if (items.length === 0) return;
    const tx = (await openOwnerDb(name)).transaction(storeName, 'readwrite');
    await Promise.all([...items.map(item => tx.store.put(item)), tx.done]);
  },
  remove: async keys => {
    if (keys.length === 0) return;
    const tx = (await openOwnerDb(name)).transaction(storeName, 'readwrite');
    await Promise.all([...keys.map(key => tx.store.delete(key)), tx.done]);
  },
  clear: async () => (await openOwnerDb(name)).clear(storeName),
});

/** The local store for an owner: this browser signed out (null) or an account. */
export const ownerStore = (owner: Owner): OwnerStore => {
  const name = dbNameFor(owner);
  return {
    sessions: idbTable(name, 'recordings'),
    states: idbTable(name, 'syncStates'),
    words: idbTable(name, 'words'),
    recalls: idbTable(name, 'recalls'),
    meta: idbTable(name, 'meta'),
  };
};

/** Removes an account's database from this browser. Closes this tab's connection first. */
export const deleteAccountDb = async (userId: string) => {
  const name = dbNameFor(userId);
  const db = open.get(name);
  open.delete(name);
  if (db) await db.then(database => database.close(), () => undefined);
  await deleteDB(name);
};
