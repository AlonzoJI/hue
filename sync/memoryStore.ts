import type { OwnerStore, Table } from './types';

// An OwnerStore kept in memory. Used by tests, and as a fallback where IndexedDB is missing.

const memoryTable = <T>(keyOf: (item: T) => string): Table<T> => {
  const rows = new Map<string, T>();
  const copy = (item: T): T => structuredClone(item);
  return {
    all: async () => [...rows.values()].map(copy),
    put: async items => { items.forEach(item => rows.set(keyOf(item), copy(item))); },
    remove: async keys => { keys.forEach(key => rows.delete(key)); },
    clear: async () => { rows.clear(); },
  };
};

export const memoryStore = (): OwnerStore => ({
  sessions: memoryTable(rec => rec.id),
  states: memoryTable(state => state.id),
  words: memoryTable(word => word.key),
  recalls: memoryTable(recall => recall.key),
  meta: memoryTable(entry => entry.key),
});
