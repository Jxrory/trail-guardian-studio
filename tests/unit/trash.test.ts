import { describe, expect, it } from 'vitest';
import { TRASH_RETENTION_MS, isTrashExpired, trashExpiresAt } from '../../src/persistence/trash';
import type { TrashItem } from '../../src/persistence/trash';

function item(deletedAt: number): TrashItem {
  return {
    id: 'trash-1',
    kind: 'document',
    name: '计划',
    deletedAt,
    expiresAt: trashExpiresAt(deletedAt),
    document: {
      id: 'doc-1',
      name: '计划',
      createdAt: deletedAt,
      updatedAt: deletedAt,
      layers: [],
      activeLayerId: null,
      view: { lat: 30, lng: 120, zoom: 13 },
      panelCollapsed: false,
    },
  };
}

describe('trash retention', () => {
  it('keeps items for 30 days and expires on the 31st day boundary', () => {
    const deletedAt = Date.parse('2026-01-01T00:00:00Z');
    const entry = item(deletedAt);
    expect(TRASH_RETENTION_MS).toBe(30 * 24 * 60 * 60 * 1000);
    expect(isTrashExpired(entry, deletedAt + TRASH_RETENTION_MS - 1)).toBe(false);
    expect(isTrashExpired(entry, deletedAt + TRASH_RETENTION_MS)).toBe(true);
  });
});
