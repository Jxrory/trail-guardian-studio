import { DEFAULT_DOCUMENT_NAME } from '../domain/constants';
import type { PlanDocument } from '../domain/types';

export type VersionKind = 'auto' | 'manual' | 'safety';

export interface DocumentVersion {
  id: string;
  documentId: string;
  kind: VersionKind;
  label: string;
  createdAt: number;
  document: PlanDocument;
}

export const AUTO_VERSION_INTERVAL_MS = 5 * 60 * 1000;
export const AUTO_VERSION_LIMIT = 10;
export const MANUAL_VERSION_LIMIT = 50;

/** Only document content counts; panning/zooming should not create snapshots. */
export function documentContentSignature(doc: PlanDocument): string {
  return JSON.stringify({ name: doc.name, layers: doc.layers });
}

export function hasVersionableContent(doc: PlanDocument): boolean {
  return doc.layers.length > 0 || doc.name.trim() !== DEFAULT_DOCUMENT_NAME;
}

export function shouldCreateAutoVersion(
  previous: PlanDocument | null,
  next: PlanDocument,
  latestAutoAt: number | null,
  now = Date.now(),
): boolean {
  if (!previous || previous.id !== next.id) return false;
  if (!hasVersionableContent(previous)) return false;
  if (latestAutoAt !== null && now - latestAutoAt < AUTO_VERSION_INTERVAL_MS) return false;
  // Signature comparison is expensive for large tracks; only do it when a snapshot is due.
  return documentContentSignature(previous) !== documentContentSignature(next);
}

/** Auto and safety snapshots share one retention bucket. */
export function autoVersionsToPrune(
  versions: DocumentVersion[],
  limit = AUTO_VERSION_LIMIT,
): string[] {
  return versions
    .filter((version) => version.kind !== 'manual')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(limit)
    .map((version) => version.id);
}

export function manualVersionCount(versions: DocumentVersion[]): number {
  return versions.filter((version) => version.kind === 'manual').length;
}

export function canCreateManualVersion(versions: DocumentVersion[]): boolean {
  return manualVersionCount(versions) < MANUAL_VERSION_LIMIT;
}
