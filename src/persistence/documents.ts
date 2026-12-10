import type { PlanDocument } from '../domain/types';
import { normalizeDocument } from '../domain/document';
import { getDb } from './db';

export async function listDocuments(): Promise<PlanDocument[]> {
  const db = await getDb();
  const docs = (await db.getAll('documents')).map(normalizeDocument);
  return docs.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadDocument(id: string): Promise<PlanDocument | undefined> {
  const db = await getDb();
  const doc = await db.get('documents', id);
  return doc ? normalizeDocument(doc) : undefined;
}

export async function saveDocument(doc: PlanDocument): Promise<void> {
  const db = await getDb();
  await db.put('documents', doc, doc.id);
}

export async function deleteDocument(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('documents', id);
}

export async function getLastDocumentId(): Promise<string | null> {
  try {
    const db = await getDb();
    const value = await db.get('settings', 'lastDocumentId');
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
}

export async function setLastDocumentId(id: string | null): Promise<void> {
  const db = await getDb();
  await db.put('settings', id, 'lastDocumentId');
}
