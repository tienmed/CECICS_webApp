import { idFieldOf, type Rec, type TableName } from './schema';
import type { DatabaseSnapshot } from './types';
import { DomainError, type DataStore } from './actions/types';

/**
 * Canonical in-memory DataStore adapter shared by local-store.ts and all test suites.
 * Eliminates ad-hoc per-test DataStore fakes while enforcing the same schema ID lookup.
 */
export function createMemoryDataStore(db: DatabaseSnapshot): DataStore {
  return {
    getAll: () => db,
    append<K extends TableName>(table: K, record: Rec<K>) {
      if (!Array.isArray(db[table])) {
        (db as unknown as Record<string, unknown[]>)[table] = [];
      }
      (db[table] as Rec<K>[]).push(record);
    },
    update<K extends TableName>(table: K, id: string, patch: Partial<Rec<K>>): Rec<K> {
      const idField = idFieldOf(table);
      const list = (db[table] || []) as Record<string, unknown>[];
      const idx = list.findIndex((r) => String(r[idField]) === String(id));
      if (idx === -1) {
        throw new DomainError('NOT_FOUND', `NOT_FOUND:${table}:${id}`);
      }
      const merged = { ...list[idx], ...patch };
      list[idx] = merged;
      return merged as Rec<K>;
    },
    removeByPredicate<K extends TableName>(table: K, predicate: (rec: Rec<K>) => boolean) {
      if (!Array.isArray(db[table])) return;
      (db[table] as Rec<K>[]) = (db[table] as Rec<K>[]).filter((r) => !predicate(r));
    },
  };
}
