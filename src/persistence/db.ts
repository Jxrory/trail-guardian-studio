import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { PlanDocument } from '../domain/types';
import type { DocumentVersion } from './versionPolicy';

interface StudioDB extends DBSchema {
  documents: { key: string; value: PlanDocument };
  versions: { key: string; value: DocumentVersion; indexes: { documentId: string } };
  settings: { key: string; value: unknown };
  tiles: { key: string; value: Blob };
}

let databasePromise: Promise<IDBPDatabase<StudioDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<StudioDB>> {
  if (!databasePromise) {
    databasePromise = openDB<StudioDB>('trail-guardian-studio', 2, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('documents')) db.createObjectStore('documents');
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
        if (!db.objectStoreNames.contains('tiles')) db.createObjectStore('tiles');
        if (!db.objectStoreNames.contains('versions')) {
          const versions = db.createObjectStore('versions', { keyPath: 'id' });
          versions.createIndex('documentId', 'documentId');
        }
      },
    });
  }
  return databasePromise;
}
