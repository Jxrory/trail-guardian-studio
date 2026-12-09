import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { PlanDocument } from '../domain/types';

interface StudioDB extends DBSchema {
  documents: { key: string; value: PlanDocument };
  settings: { key: string; value: unknown };
  tiles: { key: string; value: Blob };
}

let databasePromise: Promise<IDBPDatabase<StudioDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<StudioDB>> {
  if (!databasePromise) {
    databasePromise = openDB<StudioDB>('trail-guardian-studio', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('documents')) db.createObjectStore('documents');
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
        if (!db.objectStoreNames.contains('tiles')) db.createObjectStore('tiles');
      },
    });
  }
  return databasePromise;
}
