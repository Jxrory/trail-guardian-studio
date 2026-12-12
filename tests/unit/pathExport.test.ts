import { describe, expect, it } from 'vitest';
import { addLayer, addLeg, assignPathToLeg, createDocument, createLayer } from '../../src/domain/document';
import { ensurePathData } from '../../src/domain/track';
import type { ExportOptions, PlanDocument, Poi, Track } from '../../src/domain/types';
import { planPathExport, zipExportFiles } from '../../src/io/export';
import { strFromU8, unzipSync } from 'fflate';

const point = (lat: number, lng = 120) => ({ lat, lng, ele: 100, time: 1000 });
const options: ExportOptions = {
  includeWaypoints: true,
  includeElevation: true,
  includeTime: true,
  fileName: '计划',
};

function poi(id: string, name: string): Poi {
  return { id, type: 'water', name, desc: '', lat: 30, lng: 120, ele: 100, time: 1000 };
}

function makeDoc(): PlanDocument {
  const trackA: Track = ensurePathData({
    segments: [
      [point(1), point(1.1)],
      [point(2), point(2.1)],
    ],
    pathColors: ['#F97316', '#A855F7'],
  });
  const trackB: Track = ensurePathData({
    segments: [[point(3), point(3.1)]],
    pathColors: ['#06B6D4'],
  });
  const layerA = createLayer({ name: 'A', track: trackA, color: '#F97316' });
  const layerB = createLayer({ name: 'B', track: trackB, color: '#06B6D4' });
  let doc = createDocument('计划书');
  doc = addLayer(doc, layerA);
  doc = addLayer(doc, layerB, false);
  doc = addDocPois(doc, 'layer-a', [poi('poi-a', '水源')]);
  return doc;
}

function layerId(doc: PlanDocument, name: string): string {
  return doc.layers.find((layer) => layer.name === name)!.id;
}

function addDocPois(doc: PlanDocument, _id: string, pois: Poi[]): PlanDocument {
  return {
    ...doc,
    layers: doc.layers.map((layer) => (layer.name === 'A' ? { ...layer, pois } : layer)),
  };
}

describe('path-level export planning', () => {
  it('merges selected paths in the chosen order, one trk per layer', () => {
    const doc = makeDoc();
    const plan = planPathExport(
      doc,
      [
        { layerId: layerId(doc, 'B'), pathIndex: 0 },
        { layerId: layerId(doc, 'A'), pathIndex: 1 },
        { layerId: layerId(doc, 'A'), pathIndex: 0 },
      ],
      options,
      'merged',
    );
    expect(plan.files).toHaveLength(1);
    expect((plan.files[0].content.match(/<trk>/g) ?? []).length).toBe(2);
    expect((plan.files[0].content.match(/<trkseg>/g) ?? []).length).toBe(3);
    const content = plan.files[0].content;
    expect(content.indexOf('lat="3.0000000"')).toBeLessThan(content.indexOf('lat="2.0000000"'));
    expect(content.indexOf('lat="2.0000000"')).toBeLessThan(content.indexOf('lat="1.0000000"'));
  });

  it('splits one file per path and writes waypoints only once per layer', () => {
    const doc = makeDoc();
    const selections = [
      { layerId: layerId(doc, 'A'), pathIndex: 0 },
      { layerId: layerId(doc, 'A'), pathIndex: 1 },
      { layerId: layerId(doc, 'B'), pathIndex: 0 },
    ];
    const plan = planPathExport(doc, selections, options, 'by-path');
    expect(plan.files).toHaveLength(3);
    const archives = unzipSync(zipExportFiles(plan.files));
    const names = Object.keys(archives).sort();
    expect(names).toEqual(['A-路径 1.gpx', 'A-路径 2.gpx', 'B-路径 1.gpx']);
    expect(strFromU8(archives['A-路径 1.gpx'])).toContain('<wpt');
    expect(strFromU8(archives['A-路径 2.gpx'])).not.toContain('<wpt');
  });

  it('splits files by itinerary leg and keeps unassigned paths separate', () => {
    let doc = makeDoc();
    const layerA = doc.layers.find((layer) => layer.name === 'A')!;
    doc = addLeg(doc, layerA.id, '第 1 天');
    doc = addLeg(doc, layerA.id, '第 2 天');
    const [day1, day2] = doc.layers.find((layer) => layer.name === 'A')!.legs!;
    doc = assignPathToLeg(doc, layerA.id, 0, day1.id);
    doc = assignPathToLeg(doc, layerA.id, 1, day2.id);
    const plan = planPathExport(
      doc,
      [
        { layerId: layerId(doc, 'A'), pathIndex: 0 },
        { layerId: layerId(doc, 'A'), pathIndex: 1 },
        { layerId: layerId(doc, 'B'), pathIndex: 0 },
      ],
      options,
      'by-leg',
    );
    const names = Object.keys(unzipSync(zipExportFiles(plan.files))).sort();
    expect(names).toContain('计划书-第 1 天.gpx');
    expect(names).toContain('计划书-第 2 天.gpx');
    expect(names).toContain('计划书-未分配.gpx');
  });

  it('renders filename templates and exports selected hidden paths', () => {
    const doc = makeDoc();
    const hidden = {
      ...doc,
      layers: doc.layers.map((layer) => ({
        ...layer,
        track: { ...layer.track, pathMeta: layer.track.pathMeta && Object.fromEntries(Object.entries(layer.track.pathMeta).map(([id, meta]) => [id, { ...meta, visible: false }])) },
      })),
    };
    const plan = planPathExport(
      hidden,
      [{ layerId: layerId(hidden, 'A'), pathIndex: 0 }],
      options,
      'by-path',
      '{doc}-{layer}-{path}-{date}',
    );
    expect(plan.files).toHaveLength(1);
    expect(plan.files[0].name).toMatch(/计划书-A-路径 1-\d{8}\.gpx/);
    expect(plan.files[0].content).toContain('<trkpt');
  });

  it('skips orphan paths and reports a warning', () => {
    const doc = makeDoc();
    const plan = planPathExport(doc, [{ layerId: layerId(doc, 'A'), pathIndex: 9 }], options, 'by-path');
    expect(plan.files).toHaveLength(0);
    expect(plan.warnings.join('')).toContain('不存在');
  });
});
