import { describe, expect, it } from 'vitest';
import { addLayer, createDocument, createLayer, setLayerName } from '../../src/domain/document';
import type { PlanDocument } from '../../src/domain/types';
import {
  AUTO_VERSION_INTERVAL_MS,
  AUTO_VERSION_LIMIT,
  MANUAL_VERSION_LIMIT,
  autoVersionsToPrune,
  canCreateManualVersion,
  documentContentSignature,
  manualVersionCount,
  shouldCreateAutoVersion,
  type DocumentVersion,
} from '../../src/persistence/versionPolicy';

function sampleDoc(name = '计划'): PlanDocument {
  const doc = createDocument(name);
  return addLayer(doc, createLayer({ name: '参考轨迹', originKind: 'import' }));
}

function version(
  doc: PlanDocument,
  createdAt: number,
  kind: DocumentVersion['kind'] = 'auto',
  id = `ver-${createdAt}-${kind}`,
): DocumentVersion {
  return { id, documentId: doc.id, kind, label: kind, createdAt, document: doc };
}

describe('auto version policy', () => {
  it('ignores missing/different documents and unchanged content', () => {
    const doc = sampleDoc();
    expect(shouldCreateAutoVersion(null, doc, null)).toBe(false);
    expect(shouldCreateAutoVersion({ ...doc, id: 'other' }, doc, null)).toBe(false);
    expect(shouldCreateAutoVersion(doc, { ...doc, updatedAt: doc.updatedAt + 10 }, null)).toBe(false);
  });

  it('ignores view-only changes', () => {
    const doc = sampleDoc();
    const panned = { ...doc, view: { lat: 30, lng: 100, zoom: 12 }, panelCollapsed: true };
    expect(documentContentSignature(doc)).toBe(documentContentSignature(panned));
    expect(shouldCreateAutoVersion(doc, panned, null)).toBe(false);
  });

  it('creates the first snapshot as soon as content changes', () => {
    const doc = sampleDoc();
    const edited = { ...doc, name: '计划 B' };
    expect(shouldCreateAutoVersion(doc, edited, null)).toBe(true);
  });

  it('throttles automatic snapshots to the interval', () => {
    const doc = sampleDoc();
    const edited = setLayerName(doc, doc.layers[0].id, '改名');
    const baseline = doc.updatedAt;
    expect(shouldCreateAutoVersion(doc, edited, baseline + 1000, baseline + 1000)).toBe(false);
    expect(
      shouldCreateAutoVersion(doc, edited, baseline, baseline + AUTO_VERSION_INTERVAL_MS - 1),
    ).toBe(false);
    expect(shouldCreateAutoVersion(doc, edited, baseline, baseline + AUTO_VERSION_INTERVAL_MS)).toBe(
      true,
    );
  });

  it('keeps only the newest auto/safety snapshots and never prunes manual ones', () => {
    const doc = sampleDoc();
    const versions: DocumentVersion[] = [];
    for (let index = 0; index < AUTO_VERSION_LIMIT + 3; index += 1) {
      versions.push(version(doc, 1000 + index, index % 2 === 0 ? 'auto' : 'safety'));
    }
    versions.push(version(doc, 999, 'manual', 'manual-old'));
    versions.push(version(doc, 5000, 'manual', 'manual-new'));

    const prune = autoVersionsToPrune(versions);
    expect(prune).toHaveLength(3);
    const remainingAuto = versions
      .filter((item) => item.kind !== 'manual' && !prune.includes(item.id))
      .sort((a, b) => b.createdAt - a.createdAt);
    expect(remainingAuto).toHaveLength(AUTO_VERSION_LIMIT);
    expect(remainingAuto[0].createdAt).toBe(1000 + AUTO_VERSION_LIMIT + 2);
    expect(prune).not.toContain('manual-old');
    expect(prune).not.toContain('manual-new');
  });

  it('caps manual versions', () => {
    const doc = sampleDoc();
    const versions = Array.from({ length: MANUAL_VERSION_LIMIT }, (_, index) =>
      version(doc, index, 'manual', `manual-${index}`),
    );
    expect(manualVersionCount(versions)).toBe(MANUAL_VERSION_LIMIT);
    expect(canCreateManualVersion(versions)).toBe(false);
    expect(canCreateManualVersion(versions.slice(1))).toBe(true);
  });
});

describe('empty document guard', () => {
  it('skips snapshots of a pristine empty document', () => {
    const empty = createDocument();
    expect(shouldCreateAutoVersion(empty, { ...empty, name: '计划' }, null)).toBe(false);
  });

  it('allows snapshots of a renamed empty document', () => {
    const empty = createDocument();
    const renamed = { ...empty, name: '周末线路' };
    expect(shouldCreateAutoVersion(renamed, { ...renamed, name: '周末线路 B' }, null)).toBe(true);
  });
});
