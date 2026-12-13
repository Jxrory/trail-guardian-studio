import { describe, expect, it } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { addLayer, createDocument, createLayer } from '../../src/domain/document';
import type { PlanDocument } from '../../src/domain/types';
import type { DocumentVersion } from '../../src/persistence/versionPolicy';
import {
  FULL_BACKUP_FORMAT,
  FULL_BACKUP_VERSION,
  buildFullBackupArchive,
  parseFullBackupArchive,
} from '../../src/io/fullBackup';

function doc(name: string): PlanDocument {
  const layer = createLayer({
    name: '轨迹',
    track: { segments: [[{ lat: 30, lng: 120, ele: 100, time: null }, { lat: 30.001, lng: 120, ele: 110, time: null }]] },
    color: '#F97316',
  });
  return addLayer(createDocument(name), layer);
}

function version(document: PlanDocument): DocumentVersion {
  return {
    id: `ver-${document.id}`,
    documentId: document.id,
    kind: 'manual',
    label: '手动',
    createdAt: 1000,
    document,
  };
}

describe('full backup archive', () => {
  it('round-trips documents, versions and settings', () => {
    const a = doc('A');
    const b = doc('B');
    const bytes = buildFullBackupArchive({
      documents: [a, b],
      versionsByDocument: { [a.id]: [version(a)], [b.id]: [] },
      settings: { contourOpacity: 0.5, pace: { speedKmh: 3, ascentMetersPerHour: 300, breakMinutes: 10 } },
      appVersion: '2.0.0',
    });
    const parsed = parseFullBackupArchive(bytes);
    expect(parsed.documents).toHaveLength(2);
    expect(parsed.documents[0].document.name).toBe('A');
    expect(parsed.documents[0].versions).toHaveLength(1);
    expect(parsed.documents[1].versions).toBeUndefined();
    expect(parsed.settings?.contourOpacity).toBe(0.5);
    expect(parsed.appVersion).toBe('2.0.0');
    expect(parsed.warnings).toHaveLength(0);
  });

  it('rejects foreign formats and newer versions', () => {
    const archive = unzipSync(
      buildFullBackupArchive({ documents: [doc('A')], versionsByDocument: {} }),
    );
    archive['manifest.json'] = strToU8(
      JSON.stringify({ format: 'other', version: 2 }),
    );
    expect(() => parseFullBackupArchive(zipSync(archive))).toThrow(/不是野径工坊全量备份/);

    archive['manifest.json'] = strToU8(
      JSON.stringify({ format: FULL_BACKUP_FORMAT, version: FULL_BACKUP_VERSION + 1 }),
    );
    expect(() => parseFullBackupArchive(zipSync(archive))).toThrow(/高于当前支持/);
  });

  it('isolates a corrupt document and keeps valid documents', () => {
    const a = doc('A');
    const b = doc('B');
    const archive = unzipSync(
      buildFullBackupArchive({ documents: [a, b], versionsByDocument: {} }),
    );
    archive[`documents/${b.id}.json`] = strToU8('{broken');
    const parsed = parseFullBackupArchive(zipSync(archive));
    expect(parsed.documents).toHaveLength(1);
    expect(parsed.documents[0].document.name).toBe('A');
    expect(parsed.warnings.join('')).toContain('JSON');
  });

  it('rejects a missing manifest', () => {
    expect(() =>
      parseFullBackupArchive(zipSync({ 'documents/x.json': strToU8('{}') })),
    ).toThrow(/manifest/);
  });
});
