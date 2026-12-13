import type { PlanDocument, TrackLayer } from '../domain/types';
import { normalizeDocument } from '../domain/document';
import { newId } from '../lib/id';
import { getDb } from './db';
import { deleteVersionsForDocument, remapVersions } from './versions';

export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface TrashDocument {
  id: string;
  kind: 'document';
  name: string;
  deletedAt: number;
  expiresAt: number;
  document: PlanDocument;
}

export interface TrashLayer {
  id: string;
  kind: 'layer';
  name: string;
  deletedAt: number;
  expiresAt: number;
  layer: TrackLayer;
  parentDocumentId: string;
  originalIndex: number;
  originalGroupId: string | null;
}

export type TrashItem = TrashDocument | TrashLayer;

export function trashExpiresAt(deletedAt: number): number {
  return deletedAt + TRASH_RETENTION_MS;
}

export function isTrashExpired(item: TrashItem, now = Date.now()): boolean {
  return item.expiresAt <= now;
}

export async function listTrash(): Promise<TrashItem[]> {
  const db = await getDb();
  const items = await db.getAll('trash');
  return items.sort((a, b) => b.deletedAt - a.deletedAt);
}

export async function trashDocument(document: PlanDocument): Promise<TrashDocument> {
  const db = await getDb();
  const now = Date.now();
  const item: TrashDocument = {
    id: newId('trash'),
    kind: 'document',
    name: document.name,
    deletedAt: now,
    expiresAt: trashExpiresAt(now),
    document: structuredClone(document),
  };
  const tx = db.transaction(['documents', 'trash'], 'readwrite');
  await tx.objectStore('trash').put(item);
  await tx.objectStore('documents').delete(document.id);
  await tx.done;
  return item;
}

export async function restoreDocument(item: TrashDocument, now = Date.now()): Promise<PlanDocument> {
  const db = await getDb();
  const existing = await db.get('documents', item.document.id);
  let restored = normalizeDocument({ ...structuredClone(item.document), updatedAt: now });
  if (existing) {
    const oldId = restored.id;
    restored = { ...restored, id: newId('doc'), name: `${restored.name}（恢复）`, updatedAt: now };
    await remapVersions(oldId, restored.id);
  }
  const tx = db.transaction(['documents', 'trash'], 'readwrite');
  await tx.objectStore('documents').put(restored, restored.id);
  await tx.objectStore('trash').delete(item.id);
  await tx.done;
  return restored;
}

export async function permanentlyDeleteTrash(item: TrashItem): Promise<void> {
  const db = await getDb();
  if (item.kind === 'document') {
    await deleteVersionsForDocument(item.document.id);
    await db.delete('documents', item.document.id);
  }
  await db.delete('trash', item.id);
}

export async function trashLayer(
  parentDocumentId: string,
  layer: TrackLayer,
  originalIndex: number,
  originalGroupId: string | null,
): Promise<TrashLayer> {
  const db = await getDb();
  const now = Date.now();
  const item: TrashLayer = {
    id: newId('trash'),
    kind: 'layer',
    name: layer.name,
    deletedAt: now,
    expiresAt: trashExpiresAt(now),
    layer: structuredClone(layer),
    parentDocumentId,
    originalIndex,
    originalGroupId,
  };
  await db.put('trash', item);
  return item;
}

export async function deleteTrashItem(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('trash', id);
}

export async function restoreLayer(item: TrashLayer, now = Date.now()): Promise<PlanDocument> {
  const db = await getDb();
  const parent = await db.get('documents', item.parentDocumentId);
  if (!parent) {
    throw new Error('原文档不存在或仍在回收站，请先恢复文档');
  }
  const index = Math.max(0, Math.min(parent.layers.length, item.originalIndex));
  const groupId =
    item.originalGroupId && parent.groups?.some((group) => group.id === item.originalGroupId)
      ? item.originalGroupId
      : null;
  const layers = [...parent.layers];
  layers.splice(index, 0, { ...structuredClone(item.layer), groupId });
  const restored = normalizeDocument({
    ...parent,
    layers,
    activeLayerId: parent.activeLayerId ?? item.layer.id,
    updatedAt: now,
  });
  const tx = db.transaction(['documents', 'trash'], 'readwrite');
  await tx.objectStore('documents').put(restored, restored.id);
  await tx.objectStore('trash').delete(item.id);
  await tx.done;
  return restored;
}

export async function purgeExpiredTrash(now = Date.now()): Promise<number> {
  const items = await listTrash();
  const expired = items.filter((item) => isTrashExpired(item, now));
  for (const item of expired) await permanentlyDeleteTrash(item);
  return expired.length;
}

export async function emptyTrash(): Promise<void> {
  const items = await listTrash();
  for (const item of items) await permanentlyDeleteTrash(item);
}
