import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type {
  ExportOptions,
  PlanDocument,
  Poi,
  TrackLayer,
  TrackPoint,
} from '../../src/domain/types';
import { planExport, zipExportFiles } from '../../src/io/export';

const TIME = Date.parse('2026-12-09T02:00:00Z');

function point(lat: number, lng: number, overrides: Partial<TrackPoint> = {}): TrackPoint {
  return { lat, lng, ele: 100, time: TIME, ...overrides };
}

function poi(id: string, type: Poi['type'], name: string, lat: number, lng: number): Poi {
  return { id, type, name, desc: `${name} 说明`, lat, lng, ele: 120, time: TIME };
}

function layer(
  id: string,
  name: string,
  segments: TrackPoint[][],
  pois: Poi[] = [],
): TrackLayer {
  return {
    id,
    name,
    color: '#F97316',
    visible: true,
    locked: false,
    opacity: 1,
    track: { segments },
    pois,
    origin: { kind: 'manual', correction: 'none' },
  };
}

function documentWith(layers: TrackLayer[]): PlanDocument {
  return {
    id: 'doc-1',
    name: '测试文档',
    createdAt: 1,
    updatedAt: 2,
    layers,
    activeLayerId: layers[0]?.id ?? null,
    view: { lat: 30.245, lng: 120.125, zoom: 13 },
    panelCollapsed: false,
  };
}

function options(overrides: Partial<ExportOptions> = {}): ExportOptions {
  return {
    includeWaypoints: true,
    includeElevation: true,
    includeTime: true,
    fileName: '计划导出',
    ...overrides,
  };
}

function twoLayerDocument(): PlanDocument {
  return documentWith([
    layer(
      'layer-a',
      '甲线',
      [[point(30.1, 120.1), point(30.2, 120.2, { ele: null, time: null })]],
      [poi('poi-a', 'water', '甲线水源', 30.15, 120.15)],
    ),
    layer(
      'layer-b',
      '乙线',
      [[point(31.1, 121.1), point(31.2, 121.2)]],
      [poi('poi-b', 'camp', '乙线营地', 31.15, 121.15)],
    ),
  ]);
}

describe('planExport / single mode', () => {
  it('creates one isolated GPX file per selected layer, including its own waypoints', () => {
    const result = planExport(twoLayerDocument(), ['layer-a', 'layer-b'], options(), 'single');

    expect(result.warnings).toEqual([]);
    expect(result.files).toHaveLength(2);
    expect(result.files.map((file) => file.name)).toEqual(['甲线.gpx', '乙线.gpx']);

    const first = result.files[0].content;
    const second = result.files[1].content;
    expect(first.match(/<trk>/g)).toHaveLength(1);
    expect(first).toContain('<name>甲线</name>');
    expect(first).toContain('甲线水源');
    expect(first).not.toContain('乙线');
    expect(first).not.toContain('31.1');
    expect(second.match(/<trk>/g)).toHaveLength(1);
    expect(second).toContain('<name>乙线</name>');
    expect(second).toContain('乙线营地');
    expect(second).not.toContain('甲线');

    expect(result.pointCount).toBe(4);
    expect(result.byteLength).toBe(
      result.files.reduce(
        (total, file) => total + new TextEncoder().encode(file.content).length,
        0,
      ),
    );
  });

  it('omits waypoints from single files when includeWaypoints is false', () => {
    const result = planExport(
      twoLayerDocument(),
      ['layer-a', 'layer-b'],
      options({ includeWaypoints: false }),
      'single',
    );

    expect(result.files).toHaveLength(2);
    for (const file of result.files) {
      expect(file.content).not.toContain('<wpt');
    }
  });

  it('sanitizes layer names and de-duplicates colliding file names with (2), (3)...', () => {
    const doc = documentWith([
      layer('layer-a', '周末/线', [[point(30.1, 120.1), point(30.2, 120.2)]]),
      layer('layer-b', '周末:线', [[point(31.1, 121.1), point(31.2, 121.2)]]),
      layer('layer-c', '周末\\线', [[point(32.1, 122.1), point(32.2, 122.2)]]),
    ]);

    const result = planExport(doc, ['layer-a', 'layer-b', 'layer-c'], options(), 'single');

    expect(result.files.map((file) => file.name)).toEqual([
      '周末_线.gpx',
      '周末_线 (2).gpx',
      '周末_线 (3).gpx',
    ]);
    expect(result.pointCount).toBe(6);
  });
});

describe('planExport / merged mode', () => {
  it('creates one GPX with one trk per selected layer and the union of waypoints', () => {
    const result = planExport(
      twoLayerDocument(),
      ['layer-a', 'layer-b'],
      options({ fileName: '计划/周末.gpx' }),
      'merged',
    );

    expect(result.warnings).toEqual([]);
    expect(result.files).toHaveLength(1);
    expect(result.files[0].name).toBe('计划_周末.gpx');

    const content = result.files[0].content;
    expect(content.match(/<trk>/g)).toHaveLength(2);
    expect(content).toContain('<name>甲线</name>');
    expect(content).toContain('<name>乙线</name>');
    expect(content).toContain('甲线水源');
    expect(content).toContain('乙线营地');
    expect(content.match(/<wpt /g)).toHaveLength(2);
    expect(content.match(/<trkpt /g)).toHaveLength(4);

    expect(result.pointCount).toBe(4);
    expect(result.byteLength).toBe(new TextEncoder().encode(content).length);
  });

  it('omits the waypoint union when includeWaypoints is false', () => {
    const result = planExport(
      twoLayerDocument(),
      ['layer-a', 'layer-b'],
      options({ includeWaypoints: false }),
      'merged',
    );

    expect(result.files).toHaveLength(1);
    expect(result.files[0].content).not.toContain('<wpt');
    expect(result.files[0].content.match(/<trk>/g)).toHaveLength(2);
  });

  it('counts only the points actually written, ignoring short segments', () => {
    const doc = documentWith([
      layer('layer-a', '长段', [[point(30.1, 120.1), point(30.2, 120.2), point(30.3, 120.3)]]),
      layer('layer-b', '短段', [[point(31.1, 121.1)]], []),
    ]);

    const result = planExport(doc, ['layer-a', 'layer-b'], options(), 'merged');

    expect(result.files).toHaveLength(1);
    expect(result.pointCount).toBe(3);
    expect(result.files[0].content.match(/<trkpt /g)).toHaveLength(3);
    expect(result.warnings.some((warning) => warning.includes('短段'))).toBe(true);
  });
});

describe('planExport / empty layers', () => {
  it('skips empty-track layers with a warning while still exporting valid layers', () => {
    const doc = documentWith([
      layer('layer-a', '有效层', [[point(30.1, 120.1), point(30.2, 120.2)]]),
      layer('layer-empty', '空层', [], []),
    ]);

    const result = planExport(doc, ['layer-a', 'layer-empty'], options(), 'single');

    expect(result.files.map((file) => file.name)).toEqual(['有效层.gpx']);
    expect(result.pointCount).toBe(2);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('空层');
  });

  it('returns no files and a warning when there is no exportable content', () => {
    const doc = documentWith([layer('layer-empty', '空层', [], [])]);

    const result = planExport(doc, ['layer-empty'], options(), 'merged');

    expect(result.files).toEqual([]);
    expect(result.pointCount).toBe(0);
    expect(result.byteLength).toBe(0);
    expect(result.warnings.some((warning) => warning.includes('空层'))).toBe(true);
    expect(result.warnings.some((warning) => warning.includes('没有可导出'))).toBe(true);
  });
});

describe('zipExportFiles', () => {
  it('produces a readable ZIP containing exactly the planned file names and contents', () => {
    const plan = planExport(twoLayerDocument(), ['layer-a', 'layer-b'], options(), 'single');
    const zipped = zipExportFiles(plan.files);
    const entries = unzipSync(zipped);
    const names = Object.keys(entries).sort();

    expect(zipped).toBeInstanceOf(Uint8Array);
    expect(zipped.length).toBeGreaterThan(0);
    expect(names).toEqual(plan.files.map((file) => file.name).sort());
    for (const file of plan.files) {
      expect(strFromU8(entries[file.name])).toBe(file.content);
    }
  });

  it('keeps ZIP entry names unique when given duplicate names', () => {
    const zipped = zipExportFiles([
      { name: '重复.gpx', content: 'first' },
      { name: '重复.gpx', content: 'second' },
      { name: '重复.gpx', content: 'third' },
    ]);
    const entries = unzipSync(zipped);

    expect(Object.keys(entries).sort()).toEqual(['重复 (2).gpx', '重复 (3).gpx', '重复.gpx']);
    expect(strFromU8(entries['重复.gpx'])).toBe('first');
    expect(strFromU8(entries['重复 (2).gpx'])).toBe('second');
    expect(strFromU8(entries['重复 (3).gpx'])).toBe('third');
  });
});

describe('POI-only export', () => {
  it('exports a layer with only waypoints', () => {
    const doc = documentWith([
      layer('layer-p', '仅标注', [], [poi('poi-1', 'water', '泉眼', 30.2, 120.2)]),
    ]);
    const plan = planExport(doc, ['layer-p'], options(), 'single');
    expect(plan.files).toHaveLength(1);
    expect(plan.files[0].content).toContain('<wpt');
    expect(plan.files[0].content).not.toContain('<trkpt');
    expect(plan.pointCount).toBe(0);
  });
});
