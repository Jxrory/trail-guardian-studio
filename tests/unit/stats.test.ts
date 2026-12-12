import { describe, expect, it } from 'vitest';
import {
  addGroup,
  addLayer,
  addLeg,
  assignPathToLeg,
  createDocument,
  createLayer,
  documentStats,
  groupStats,
  moveLayerToGroup,
  setLayerLocked,
} from '../../src/domain/document';
import {
  combineTrackStats,
  ensurePathData,
  estimateTravelTime,
  pathStats,
  selectionStats,
  trackStats,
  legStats,
} from '../../src/domain/track';
import type { Track, TrackStats } from '../../src/domain/types';

const point = (lat: number, ele: number | null = null, time: number | null = null) => ({
  lat,
  lng: 120,
  ele,
  time,
});

const track = (): Track => ({
  segments: [
    [point(30, 100, 1000), point(30.001, 90, 2000), point(30.002, 95, 3000)],
    [point(30.01, 100, 4000), point(30.011, 110, 5000)],
  ],
});

const stats = (overrides: Partial<TrackStats> = {}): TrackStats => ({
  pointCount: 5,
  distanceMeters: 5000,
  elevationGainMeters: 600,
  elevationLossMeters: 100,
  startTime: null,
  endTime: null,
  hasElevationData: true,
  ...overrides,
});

describe('track stats', () => {
  it('computes gain and loss with the 1m threshold', () => {
    const result = trackStats({
      segments: [
        [point(30, 100), point(30.001, 100.5), point(30.002, 99.5), point(30.003, 105), point(30.004, 95)],
      ],
    });
    expect(result.elevationGainMeters).toBe(5.5);
    expect(result.elevationLossMeters).toBe(11);
    expect(result.hasElevationData).toBe(true);
  });

  it('computes per-path and selection stats without connecting gaps', () => {
    const paths = ensurePathData(track());
    const first = pathStats(paths, 0);
    expect(first.pointCount).toBe(3);
    expect(first.elevationGainMeters).toBe(5);
    expect(first.elevationLossMeters).toBe(10);

    const selected = selectionStats(paths, {
      layerId: 'layer',
      vertices: [
        { segment: 1, index: 0 },
        { segment: 1, index: 1 },
      ],
    });
    expect(selected.pointCount).toBe(2);
    expect(selected.distanceMeters).toBeGreaterThan(0);
    expect(selected.elevationGainMeters).toBe(10);
  });

  it('combines stats with the earliest start and latest end', () => {
    const combined = combineTrackStats([
      stats({ startTime: 200, endTime: 300 }),
      stats({ startTime: 100, endTime: 500, pointCount: 2, distanceMeters: 1000 }),
    ]);
    expect(combined.pointCount).toBe(7);
    expect(combined.distanceMeters).toBe(6000);
    expect(combined.startTime).toBe(100);
    expect(combined.endTime).toBe(500);
  });
});

describe('time estimate', () => {
  it('uses distance, ascent, speed, ascent rate and breaks', () => {
    const pace = { speedKmh: 5, ascentMetersPerHour: 600, breakMinutes: 15 };
    const estimate = estimateTravelTime(stats(), pace);
    expect(estimate.movingMinutes).toBe(120);
    expect(estimate.totalMinutes).toBe(135);
  });

  it('clamps pace values and falls back to distance when elevation is missing', () => {
    const estimate = estimateTravelTime(
      stats({ elevationGainMeters: 0, hasElevationData: false }),
      { speedKmh: 0, ascentMetersPerHour: 0, breakMinutes: 999 },
    );
    expect(estimate.movingMinutes).toBe(300);
    expect(estimate.totalMinutes).toBe(420);
  });
});

describe('document and group stats', () => {
  it('excludes locked reference layers by default and can include them', () => {
    let doc = createDocument('统计');
    doc = addLayer(doc, createLayer({ name: '参考', track: track(), color: '#F97316' }));
    doc = addLayer(doc, createLayer({ name: '计划', track: track(), color: '#A855F7' }), false);
    const reference = doc.layers.find((layer) => layer.name === '参考')!;
    doc = setLayerLocked(doc, reference.id, true);
    doc = addGroup(doc, '参考组');
    const groupId = doc.groups![0].id;
    doc = moveLayerToGroup(doc, reference.id, groupId);

    const excluded = documentStats(doc);
    expect(excluded.pointCount).toBe(5);
    const included = documentStats(doc, true);
    expect(included.pointCount).toBe(10);
    expect(groupStats(doc, groupId).pointCount).toBe(5);
    expect(groupStats(doc, groupId).hasElevationData).toBe(true);
  });

  it('sums only paths assigned to a leg', () => {
    let doc = createDocument('行程段统计');
    const layer = createLayer({ name: '计划', track: ensurePathData(track()), color: '#F97316' });
    doc = addLayer(doc, layer);
    doc = addLeg(doc, layer.id, '第 1 天');
    doc = addLeg(doc, layer.id, '第 2 天');
    const [firstLeg, secondLeg] = doc.layers[0].legs!;
    doc = assignPathToLeg(doc, layer.id, 0, firstLeg.id);
    doc = assignPathToLeg(doc, layer.id, 1, secondLeg.id);
    const first = legStats(doc.layers[0], firstLeg.id);
    const second = legStats(doc.layers[0], secondLeg.id);
    expect(first.pointCount).toBe(3);
    expect(second.pointCount).toBe(2);
    expect(first.distanceMeters + second.distanceMeters).toBeCloseTo(
      trackStats(doc.layers[0].track).distanceMeters,
      5,
    );
  });
});
