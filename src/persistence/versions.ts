import { newId } from '../lib/id';
import type { PlanDocument } from '../domain/types';
import { getDb } from './db';
import {
  autoVersionsToPrune,
  canCreateManualVersion,
  MANUAL_VERSION_LIMIT,
  type DocumentVersion,
  type VersionKind,
} from './versionPolicy';

export class VersionLimitError extends Error {
  constructor() {
    super(`手动版本最多保存 ${MANUAL_VERSION_LIMIT} 个，请先删除旧版本`);
    this.name = 'VersionLimitError';
  }
}

export async function listVersions(documentId: string): Promise<DocumentVersion[]> {
  const db = await getDb();
  const rows = await db.getAllFromIndex('versions', 'documentId', documentId);
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function latestAutoVersionAt(documentId: string): Promise<number | null> {
  const db = await getDb();
  const value = await db.get('settings', latestAutoKey(documentId));
  return typeof value === 'number' ? value : null;
}

function latestAutoKey(documentId: string): string {
  return `versionLatestAuto:${documentId}`;
}

export async function createVersion(
  document: PlanDocument,
  kind: VersionKind,
  label: string,
  options: { ignoreManualLimit?: boolean } = {},
): Promise<DocumentVersion> {
  const db = await getDb();
  const existing = await listVersions(document.id);
  if (kind === 'manual' && !options.ignoreManualLimit && !canCreateManualVersion(existing)) {
    throw new VersionLimitError();
  }

  const version: DocumentVersion = {
    id: newId('ver'),
    documentId: document.id,
    kind,
    label: label.trim(),
    createdAt: Date.now(),
    document: structuredClone(document),
  };
  await db.put('versions', version);
  if (kind !== 'manual') {
    await db.put('settings', version.createdAt, latestAutoKey(document.id));
  }
  await pruneAutoVersions([...existing, version]);
  return version;
}

async function pruneAutoVersions(versions: DocumentVersion[]): Promise<void> {
  const staleIds = autoVersionsToPrune(versions);
  if (staleIds.length === 0) return;
  const db = await getDb();
  const tx = db.transaction('versions', 'readwrite');
  await Promise.all(staleIds.map((id) => tx.store.delete(id)));
  await tx.done;
}

export async function deleteVersion(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('versions', id);
}

export async function deleteVersionsForDocument(documentId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('versions', 'readwrite');
  const index = tx.store.index('documentId');
  for await (const cursor of index.iterate(documentId)) {
    await cursor.delete();
  }
  await tx.done;
  await db.delete('settings', latestAutoKey(documentId));
}

export async function remapVersions(oldDocumentId: string, newDocumentId: string): Promise<void> {
  const db = await getDb();
  const versions = await listVersions(oldDocumentId);
  const tx = db.transaction('versions', 'readwrite');
  for (const version of versions) {
    const next = {
      ...version,
      documentId: newDocumentId,
      document: { ...version.document, id: newDocumentId },
    };
    await tx.store.put(next);
    await tx.store.delete(version.id);
  }
  await tx.done;
  await db.delete('settings', `versionLatestAuto:${oldDocumentId}`);
}

export async function importVersions(
  documentId: string,
  versions: DocumentVersion[],
): Promise<void> {
  const db = await getDb();
  let latestAuto: number | null = null;
  const tx = db.transaction('versions', 'readwrite');
  for (const version of versions) {
    const next: DocumentVersion = {
      ...version,
      id: newId('ver'),
      documentId,
      document: { ...version.document, id: documentId },
    };
    if (next.kind !== 'manual') {
      latestAuto = Math.max(latestAuto ?? 0, next.createdAt);
    }
    await tx.store.put(next);
  }
  await tx.done;
  if (latestAuto !== null) {
    await db.put('settings', latestAuto, `versionLatestAuto:${documentId}`);
  }
}

export async function replaceVersions(
  documentId: string,
  versions: DocumentVersion[],
): Promise<void> {
  await deleteVersionsForDocument(documentId);
  if (versions.length > 0) await importVersions(documentId, versions);
}
