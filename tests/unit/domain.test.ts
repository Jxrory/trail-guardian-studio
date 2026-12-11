import { describe, expect, it } from 'vitest';
import {
  appendNewSegment,
  applyDrawnPath,
  assignPathColors,
  checkPaths,
  continueFromAnchor,
  deleteSelection,
  findPathGaps,
  findPathOverlaps,
  extractSegmentRange,
  insertPointAtFraction,
  isClosedSegment,
  layerStats,
  mergeCoincidentPaths,
  mergeNearbyPaths,
  mergeOverlappingPaths,
  mergePastedPath,
  nextPathColor,
  setPathColor,
  splitTrack,
  subdivideLongSegments,
  buildProfile,
  trackOpenEnds,
} from '../../src/domain/track';
import {
  addLayer,
  createDocument,
  createLayer,
  duplicateLayer,
  layersFromImportedFile,
  removeLayer,
  setLayerLocked,
  setLayerName,
  setLayerOpacity,
  setActiveLayer,
  updateLayerTrack,
  LayerLockedError,
} from '../../src/domain/document';
import { distanceMeters, gcj02ToWgs84, wgs84ToGcj02 } from '../../src/domain/geo';
import type { ImportedFile, Track, TrackLayer } from '../../src/domain/types';

const makeTrack = (): Track => ({
  segments: [
    [
      { lat: 30.0, lng: 120.0, ele: 100, time: 1000 },
      { lat: 30.001, lng: 120.0, ele: 110, time: 2000 },
      { lat: 30.002, lng: 120.0, ele: 120, time: 3000 },
      { lat: 30.003, lng: 120.0, ele: 130, time: 4000 },
      { lat: 30.004, lng: 120.0, ele: 140, time: 5000 },
    ],
  ],
});

const makeLayer = (): TrackLayer =>
  createLayer({ name: '测试轨迹', track: makeTrack(), color: '#F97316' });

describe('geo distance', () => {
  it('measures one degree of latitude as about 111 km', () => {
    const distance = distanceMeters({ lat: 30, lng: 120 }, { lat: 31, lng: 120 });
    expect(distance).toBeGreaterThan(110_900);
    expect(distance).toBeLessThan(111_400);
  });

  it('round-trips a WGS84 point through GCJ-02 within one metre', () => {
    const original = { lat: 30.245, lng: 120.125 };
    const gcj = wgs84ToGcj02(original.lat, original.lng);
    const restored = gcj02ToWgs84(gcj.lat, gcj.lng);
    expect(distanceMeters(original, restored)).toBeLessThan(1);
  });
});

describe('selection deletion', () => {
  it('deletes a middle range and keeps the two cut endpoints connected', () => {
    const track = makeTrack();
    const result = deleteSelection(track, [
      { segment: 0, index: 1 },
      { segment: 0, index: 2 },
      { segment: 0, index: 3 },
    ]);
    expect(result.segments[0]).toHaveLength(2);
    expect(result.segments[0][0].lat).toBeCloseTo(30.0);
    expect(result.segments[0][1].lat).toBeCloseTo(30.004);
  });

  it('truncates a head range without adding a connector', () => {
    const track = makeTrack();
    const result = deleteSelection(track, [
      { segment: 0, index: 0 },
      { segment: 0, index: 1 },
    ]);
    expect(result.segments[0]).toHaveLength(3);
    expect(result.segments[0][0].lat).toBeCloseTo(30.002);
  });

  it('removes a whole segment when all its vertices are selected', () => {
    const track = makeTrack();
    const result = deleteSelection(
      track,
      [0, 1, 2, 3, 4].map((index) => ({ segment: 0, index })),
    );
    expect(result.segments).toHaveLength(0);
  });

  it('removes scattered vertices and reconnects neighbours', () => {
    const track = makeTrack();
    const result = deleteSelection(track, [
      { segment: 0, index: 1 },
      { segment: 0, index: 3 },
    ]);
    expect(result.segments[0].map((point) => point.lat)).toEqual([30.0, 30.002, 30.004]);
  });
});

describe('vertex editing', () => {
  it('inserts an interpolated vertex between two points', () => {
    const result = insertPointAtFraction(makeTrack(), 0, 1, 0.5);
    expect(result?.segments[0]).toHaveLength(6);
    expect(result?.segments[0][2].lat).toBeCloseTo(30.0015);
    expect(result?.segments[0][2].ele).toBe(115);
    expect(result?.segments[0][2].time).toBe(2500);
  });

  it('subdivides segments longer than the maximum spacing and interpolates ele/time', () => {
    const result = subdivideLongSegments(makeTrack(), 50);
    expect(result.inserted).toBe(8);
    expect(result.track.segments[0]).toHaveLength(13);
    const points = result.track.segments[0];
    for (let index = 1; index < points.length; index += 1) {
      expect(distanceMeters(points[index - 1], points[index])).toBeLessThan(50 + 0.5);
    }
    expect(points[1].ele).toBe(103);
    expect(points[2].ele).toBe(107);
    expect(points[1].time).toBe(1333);
  });

  it('keeps short segments untouched and preserves path colors', () => {
    const colored: Track = { ...makeTrack(), pathColors: ['#F97316'] };
    const result = subdivideLongSegments(colored, 200);
    expect(result.inserted).toBe(0);
    expect(result.track.segments[0]).toHaveLength(5);
    expect(result.track.pathColors).toEqual(['#F97316']);
    expect(result.track.segments[0][0]).not.toBe(colored.segments[0][0]);
  });

  it('splits a track at a vertex and keeps that vertex on both sides', () => {
    const { first, second } = splitTrack(makeTrack(), { segment: 0, index: 2 });
    expect(first.segments[0]).toHaveLength(3);
    expect(second.segments[0]).toHaveLength(3);
    expect(first.segments[0][2].lat).toBeCloseTo(30.002);
    expect(second.segments[0][0].lat).toBeCloseTo(30.002);
  });
});

describe('draw anchors', () => {
  const point = (lat: number, lng = 120) => ({ lat, lng, ele: null, time: null });

  it('lists open ends of every segment and skips closed segments', () => {
    const track: Track = {
      segments: [
        [point(1), point(2), point(3)],
        [point(4), point(5), point(6)],
        [point(7), point(8), point(7)],
      ],
    };
    const ends = trackOpenEnds(track);
    expect(ends.map((end) => `${end.segment}:${end.end}`)).toEqual([
      '0:start',
      '0:end',
      '1:start',
      '1:end',
    ]);
    expect(isClosedSegment(track.segments[2])).toBe(true);
  });

  it('continues the middle segment and removes the duplicate anchor', () => {
    const track: Track = {
      segments: [
        [point(1), point(2)],
        [point(3), point(4), point(5)],
        [point(6), point(7)],
      ],
    };
    const result = continueFromAnchor(track, [point(5), point(5.5), point(6)], {
      segment: 1,
      end: 'end',
    });
    expect(result.segments[1].map((item) => item.lat)).toEqual([3, 4, 5, 5.5, 6]);
    expect(result.segments[0]).toHaveLength(2);
    expect(result.segments[2]).toHaveLength(2);
  });

  it('prepends from a segment start in draw order', () => {
    const track: Track = { segments: [[point(1), point(2), point(3)]] };
    const result = continueFromAnchor(track, [point(1), point(0.5), point(0)], {
      segment: 0,
      end: 'start',
    });
    expect(result.segments[0].map((item) => item.lat)).toEqual([0, 0.5, 1, 2, 3]);
  });

  it('closes a segment when a start continuation returns to its other end', () => {
    const track: Track = { segments: [[point(1), point(2), point(3)]] };
    const result = continueFromAnchor(track, [point(1), point(0), point(3)], {
      segment: 0,
      end: 'start',
    });
    expect(result.segments[0].map((item) => item.lat)).toEqual([3, 0, 1, 2, 3]);
    expect(isClosedSegment(result.segments[0])).toBe(true);
  });

  it('merges the drawn end anchor with another path', () => {
    const track: Track = {
      segments: [
        [point(1), point(2), point(3)],
        [point(4), point(5), point(6)],
      ],
    };
    const result = applyDrawnPath(
      track,
      [point(3), point(3.5), point(4)],
      { segment: 0, end: 'end' },
      { segment: 1, end: 'start' },
    );
    expect(result.merges).toBe(1);
    expect(result.track.segments).toHaveLength(1);
    expect(result.track.segments[0].map((item) => item.lat)).toEqual([1, 2, 3, 3.5, 4, 5, 6]);
  });

  it('merges a head attachment in the correct direction', () => {
    const track: Track = {
      segments: [
        [point(1), point(2)],
        [point(4), point(5)],
      ],
    };
    const result = applyDrawnPath(
      track,
      [point(1), point(0), point(4)],
      { segment: 0, end: 'start' },
      { segment: 1, end: 'start' },
    );
    expect(result.merges).toBe(1);
    expect(result.track.segments).toHaveLength(1);
    expect(result.track.segments[0].map((item) => item.lat)).toEqual([5, 4, 0, 1, 2]);
  });

  it('closes a path without merging another path', () => {
    const track: Track = { segments: [[point(1), point(2), point(3)]] };
    const result = applyDrawnPath(
      track,
      [point(1), point(0), point(3)],
      { segment: 0, end: 'start' },
      { segment: 0, end: 'end' },
    );
    expect(result.merges).toBe(0);
    expect(result.closed).toBe(true);
    expect(result.track.segments).toHaveLength(1);
  });

  it('pastes a far path as a separate path and a touching path as a merge', () => {
    const track: Track = { segments: [[point(1), point(2), point(3)]] };
    const far = mergePastedPath(track, [point(10), point(11)]);
    expect(far.merges).toBe(0);
    expect(far.track.segments).toHaveLength(2);

    const touching = mergePastedPath(track, [point(3), point(4), point(5)]);
    expect(touching.merges).toBe(1);
    expect(touching.track.segments).toHaveLength(1);
    expect(touching.track.segments[0].map((item) => item.lat)).toEqual([1, 2, 3, 4, 5]);
  });

  it('detects and merges overlapping copied paths, removing contained duplicates', () => {
    const p = (lat: number) => ({ lat, lng: 120, ele: null, time: null });
    const shared = [p(1), p(2), p(3), p(4), p(5)];
    const track: Track = {
      segments: [
        [...shared, p(6), p(7)],
        [p(10), p(11), p(12), p(13), p(14), ...shared],
        [p(5), p(4), p(3)],
      ],
      pathColors: ['#F97316', '#A855F7', '#EAB308'],
    };
    const overlaps = findPathOverlaps(track);
    expect(overlaps.some((overlap) => overlap.kind === 'end' && overlap.overlapPoints === 5)).toBe(true);
    expect(overlaps.some((overlap) => overlap.kind === 'contained')).toBe(true);

    const merged = mergeOverlappingPaths(track);
    expect(merged.track.segments).toHaveLength(1);
    expect(merged.track.segments[0].map((item) => item.lat)).toEqual([
      10, 11, 12, 13, 14, 1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(merged.track.pathColors).toHaveLength(1);
  });

  it('finds gap endpoints and merges nearby paths', () => {
    const track: Track = {
      segments: [
        [{ lat: 1, lng: 1, ele: null, time: null }, { lat: 1.001, lng: 1, ele: null, time: null }],
        [{ lat: 1.00109, lng: 1, ele: null, time: null }, { lat: 1.002, lng: 1, ele: null, time: null }],
      ],
      pathColors: ['#F97316', '#A855F7'],
    };
    const gaps = findPathGaps(track, 50);
    expect(gaps).toHaveLength(1);
    expect(gaps[0].distanceMeters).toBeGreaterThan(9);
    expect(gaps[0].distanceMeters).toBeLessThan(11);

    const merged = mergeNearbyPaths(track, 50);
    expect(merged.merges).toBe(1);
    expect(merged.track.segments).toHaveLength(1);
    expect(merged.track.pathColors).toEqual(['#F97316']);
  });

  it('reports path count and orphan points', () => {
    const track: Track = {
      segments: [
        [point(1), point(2), point(3)],
        [point(4)],
        [point(10), point(11), point(12)],
      ],
    };
    const result = checkPaths(track);
    expect(result.pathCount).toBe(2);
    expect(result.orphanPointCount).toBe(1);
    expect(result.independentPathCount).toBe(2);
  });

  it('adds a disconnected segment without changing existing segments', () => {
    const track: Track = { segments: [[point(1), point(2)]] };
    const result = appendNewSegment(track, [point(5), point(6)]);
    expect(result.segments).toHaveLength(2);
    expect(result.segments[0].map((item) => item.lat)).toEqual([1, 2]);
    expect(result.segments[1].map((item) => item.lat)).toEqual([5, 6]);
  });
});

describe('path colors', () => {
  const point = (lat: number) => ({ lat, lng: 120, ele: null, time: null });

  it('fills distinct colors anchored on the layer color', () => {
    const track: Track = { segments: [[point(1)], [point(2)], [point(3)]] };
    const assigned = assignPathColors(track, '#F97316');
    expect(assigned.pathColors).toHaveLength(3);
    expect(assigned.pathColors?.[0]).toBe('#F97316');
    expect(new Set(assigned.pathColors).size).toBe(3);
    expect(nextPathColor(assigned, '#F97316')).not.toBe(assigned.pathColors?.[1]);
  });

  it('keeps the base path color when two paths merge', () => {
    const result = mergeCoincidentPaths({
      segments: [[point(1), point(2)], [point(2), point(3)]],
      pathColors: ['#F97316', '#A855F7'],
    });
    expect(result.merges).toBe(1);
    expect(result.track.segments).toHaveLength(1);
    expect(result.track.pathColors).toEqual(['#F97316']);
  });

  it('updates one path color without changing the others', () => {
    const assigned = assignPathColors(
      { segments: [[point(1)], [point(2)]] },
      '#F97316',
    );
    const updated = setPathColor(assigned, 1, '#000000', '#F97316');
    expect(updated.pathColors?.[0]).toBe(assigned.pathColors?.[0]);
    expect(updated.pathColors?.[1]).toBe('#000000');
  });
});

describe('extract range', () => {
  it('extracts from a fraction inside a segment and interpolates endpoints', () => {
    const segment = makeTrack().segments[0];
    const result = extractSegmentRange(
      segment,
      { segment: 0, index: 1, fraction: 0.5 },
      { segment: 0, index: 3, fraction: 0.5 },
    );
    expect(result).toHaveLength(4);
    expect(result[0].lat).toBeCloseTo(30.0015);
    expect(result[result.length - 1].lat).toBeCloseTo(30.0035);
    expect(result[0].ele).toBe(115);
    expect(result[result.length - 1].ele).toBe(135);
  });
});

describe('layer stats and profile', () => {
  it('counts points, distance and elevation gain', () => {
    const stats = layerStats(makeLayer());
    expect(stats.pointCount).toBe(5);
    expect(stats.segmentCount).toBe(1);
    expect(stats.distanceMeters).toBeGreaterThan(400);
    expect(stats.elevationGainMeters).toBe(40);
  });

  it('builds a profile with cumulative distance per segment', () => {
    const track: Track = {
      segments: [makeTrack().segments[0], makeTrack().segments[0]],
    };
    const profile = buildProfile(track);
    expect(profile).toHaveLength(2);
    expect(profile[0].points[0].distance).toBe(0);
    expect(profile[1].points[0].distance).toBe(profile[0].points.at(-1)?.distance);
  });
});

describe('document and layer operations', () => {
  it('creates layers above existing ones and makes them active', () => {
    const doc = createDocument('周末');
    const first = addLayer(doc, makeLayer());
    const second = addLayer(first, createLayer({ name: '第二层' }));
    expect(second.layers.map((layer) => layer.name)).toEqual(['第二层', '测试轨迹']);
    expect(second.activeLayerId).toBe(second.layers[0].id);
  });

  it('duplicates layers unlocked with new ids', () => {
    const doc = addLayer(createDocument(), makeLayer());
    const duplicated = duplicateLayer(doc, doc.layers[0].id);
    expect(duplicated.layers).toHaveLength(2);
    expect(duplicated.layers[0].locked).toBe(false);
    expect(duplicated.layers[0].name).toContain('副本');
    expect(duplicated.layers[0].id).not.toBe(doc.layers[0].id);
    expect(duplicated.layers[0].pois).not.toBe(doc.layers[0].pois);
  });

  it('removes the active layer and selects the layer below', () => {
    const doc = addLayer(createDocument(), createLayer({ name: 'A' }));
    const withB = addLayer(doc, createLayer({ name: 'B' }));
    const secondId = withB.layers[1].id;
    setActiveLayer(withB, secondId);
    const removed = removeLayer(withB, secondId);
    expect(removed.activeLayerId).toBe(withB.layers[0].id);
  });

  it('refuses content edits on a locked layer', () => {
    const doc = addLayer(createDocument(), makeLayer());
    const locked = setLayerLocked(doc, doc.layers[0].id, true);
    expect(() => updateLayerTrack(locked, locked.layers[0].id, (track) => track)).toThrow(LayerLockedError);
  });

  it('clamps opacity and renames layers', () => {
    const doc = addLayer(createDocument(), makeLayer());
    const id = doc.layers[0].id;
    expect(setLayerOpacity(doc, id, 0.01).layers[0].opacity).toBe(0.1);
    expect(setLayerOpacity(doc, id, 2).layers[0].opacity).toBe(1);
    expect(setLayerName(doc, id, '  新名字  ').layers[0].name).toBe('新名字');
  });
});

describe('import mapping', () => {
  const imported: ImportedFile = {
    fileName: '周末轨迹.gpx',
    tracks: [
      {
        name: '上午',
        segments: [makeTrack().segments[0]],
      },
      {
        name: '下午',
        segments: [makeTrack().segments[0], makeTrack().segments[0]],
      },
    ],
    waypoints: [
      { type: 'water', name: '水源', desc: '', lat: 30.01, lng: 120.01, ele: 100, time: null },
      { type: 'camp', name: '营地', desc: '', lat: 30.02, lng: 120.02, ele: 110, time: null },
    ],
    warnings: [],
    skippedPoints: 0,
  };

  it('creates one locked layer by default, with all tracks and waypoints', () => {
    const { layers } = layersFromImportedFile(
      imported,
      { identity: 'reference', splitPerTrk: false, correction: 'none', includeWaypoints: true },
      0,
    );
    expect(layers).toHaveLength(1);
    expect(layers[0].locked).toBe(true);
    expect(layers[0].track.segments).toHaveLength(3);
    expect(layers[0].pois).toHaveLength(2);
  });

  it('splits per trk and attaches waypoints to the first split layer', () => {
    const { layers, warnings } = layersFromImportedFile(
      imported,
      { identity: 'mine', splitPerTrk: true, correction: 'none', includeWaypoints: true },
      0,
    );
    expect(layers).toHaveLength(2);
    expect(layers[0].locked).toBe(false);
    expect(layers[0].pois).toHaveLength(2);
    expect(layers[1].pois).toHaveLength(0);
    expect(warnings.join(' ')).toContain('第一个');
  });

  it('creates a POI-only layer when there are no tracks', () => {
    const file: ImportedFile = { ...imported, tracks: [] };
    const { layers } = layersFromImportedFile(
      file,
      { identity: 'reference', splitPerTrk: false, correction: 'none', includeWaypoints: true },
      0,
    );
    expect(layers).toHaveLength(1);
    expect(layers[0].track.segments).toHaveLength(0);
    expect(layers[0].pois).toHaveLength(2);
  });
});

describe('waypoint correction', () => {
  it('corrects waypoints together with the track', () => {
    const file: ImportedFile = {
      fileName: 'gcj.gpx',
      tracks: [],
      waypoints: [
        { type: 'water', name: '泉', desc: '', lat: 30.245, lng: 120.125, ele: null, time: null },
      ],
      warnings: [],
      skippedPoints: 0,
    };
    const { layers } = layersFromImportedFile(
      file,
      { identity: 'reference', splitPerTrk: false, correction: 'gcj02', includeWaypoints: true },
      0,
    );
    const corrected = layers[0].pois[0];
    expect(corrected.lat).not.toBeCloseTo(30.245, 6);
    expect(corrected.lng).not.toBeCloseTo(120.125, 6);
  });
});
