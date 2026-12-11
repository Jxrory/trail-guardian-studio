import { describe, expect, it } from 'vitest';
import { addLayer, createDocument, createLayer } from '../../src/domain/document';
import { backupFileName, BACKUP_FORMAT, parseDocumentBackup, serializeDocumentBackup } from '../../src/io/documentBackup';
import type { PlanDocument, Poi, Track, TrackLayer } from '../../src/domain/types';

const point = (lat: number, lng: number, ele: number | null = null, time: number | null = null) => ({
  lat,
  lng,
  ele,
  time,
});

const makeDoc = (): PlanDocument => {
  const track: Track = {
    segments: [
      [point(30, 120, 100, 1000), point(30.001, 120, 110, 2000), point(30.002, 120, 120, 3000)],
      [point(30.002, 120), point(30.003, 120.001)],
    ],
    pathColors: ['#F97316', '#06B6D4'],
  };
  const poi: Poi = {
    id: 'poi-1',
    type: 'camp',
    name: '营地',
    desc: '过夜',
    lat: 30.001,
    lng: 120,
    ele: 110,
    time: null,
  };
  const layer: TrackLayer = {
    ...createLayer({ name: '计划层', track, color: '#F97316' }),
    locked: false,
    opacity: 0.8,
    pois: [poi],
    origin: { kind: 'import', fileName: 'reference.gpx', importedAt: 12345, correction: 'gcj02' },
  };
  const doc = addLayer(createDocument('测试计划'), layer);
  return { ...doc, view: { lat: 30.2, lng: 120.1, zoom: 14 }, panelCollapsed: true };
};

describe('document backup', () => {
  it('round-trips a whole document through serialize and parse', () => {
    const doc = makeDoc();
    const restored = parseDocumentBackup(serializeDocumentBackup(doc, 999));
    expect(restored).toEqual(doc);
    expect(restored.layers[0].track.pathColors).toEqual(['#F97316', '#06B6D4']);
    expect(restored.layers[0].pois[0]).toMatchObject({ name: '营地', type: 'camp', ele: 110 });
    expect(restored.view).toEqual({ lat: 30.2, lng: 120.1, zoom: 14 });
    expect(restored.panelCollapsed).toBe(true);
    expect(restored.activeLayerId).toBe(doc.layers[0].id);
  });

  it('accepts a bare PlanDocument JSON without the wrapper', () => {
    const doc = makeDoc();
    const restored = parseDocumentBackup(JSON.stringify(doc));
    expect(restored.name).toBe('测试计划');
    expect(restored.layers).toHaveLength(1);
    expect(restored.layers[0].track.segments).toHaveLength(2);
  });

  it('fills missing ids, colors and opacity while keeping the document usable', () => {
    const doc = makeDoc();
    const raw = {
      name: '手写备份',
      layers: [
        {
          name: '零散层',
          visible: false,
          track: { segments: [[point(30, 120), point(30.001, 120.001)]] },
        },
      ],
      activeLayerId: 'missing-layer',
    };
    const restored = parseDocumentBackup(JSON.stringify(raw));
    expect(restored.id.length).toBeGreaterThan(0);
    expect(restored.layers[0].id.length).toBeGreaterThan(0);
    expect(restored.layers[0].color).toMatch(/^#/);
    expect(restored.layers[0].opacity).toBe(1);
    expect(restored.layers[0].visible).toBe(false);
    expect(restored.layers[0].locked).toBe(true);
    expect(restored.layers[0].origin).toEqual({ kind: 'manual', correction: 'none', fileName: undefined, importedAt: undefined });
    expect(restored.activeLayerId).toBeNull();
    expect(restored.panelCollapsed).toBe(false);
    expect(doc.layers).toHaveLength(1);
  });

  it('rejects invalid JSON, foreign formats and newer versions', () => {
    expect(() => parseDocumentBackup('not json')).toThrow(/JSON/);
    expect(() => parseDocumentBackup(JSON.stringify({ format: 'something-else', version: 1 }))).toThrow(
      /不是野径工坊/,
    );
    expect(() =>
      parseDocumentBackup(
        JSON.stringify({ format: BACKUP_FORMAT, version: 2, document: makeDoc() }),
      ),
    ).toThrow(/高于当前支持/);
    expect(() => parseDocumentBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 0 }))).toThrow(/版本号/);
  });

  it('rejects corrupt coordinates and missing layers', () => {
    const doc = makeDoc();
    const broken = {
      ...doc,
      layers: [{ ...doc.layers[0], track: { segments: [[{ lat: 120, lng: 0, ele: null, time: null }]] } }],
    };
    expect(() => parseDocumentBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, document: broken }))).toThrow(
      /经纬度无效/,
    );
    expect(() => parseDocumentBackup(JSON.stringify({ name: '空文档' }))).toThrow(/图层列表/);
  });

  it('builds a readable file name with a timestamp', () => {
    const doc = makeDoc();
    expect(backupFileName(doc, new Date(2026, 11, 11, 9, 5))).toBe('测试计划-20261211-0905.tgstudio');
  });
});
