import { describe, expect, it } from 'vitest';
import {
  addLayer,
  createDocument,
  createLayer,
  duplicateLayer,
  normalizeDocument,
} from '../../src/domain/document';
import {
  appendNewSegment,
  checkPaths,
  deleteSelection,
  duplicateTrack,
  ensurePathData,
  mergeCoincidentPaths,
  movePathOrder,
  pathMetaAt,
  pathStats,
  removePath,
  reverseTrack,
  setPathLeg,
  setPathLocked,
  setPathVisible,
  splitTrack,
} from '../../src/domain/track';
import type { ItineraryLeg, LayerGroup, PlanDocument, Track, TrackPoint } from '../../src/domain/types';

const point = (lat: number, lng: number, ele: number | null = null): TrackPoint => ({
  lat,
  lng,
  ele,
  time: null,
});

const threePaths = (): Track => ({
  segments: [
    [point(30, 120), point(30.001, 120), point(30.002, 120)],
    [point(30.002, 120), point(30.003, 120.001)],
    [point(30.01, 120.01), point(30.011, 120.011)],
  ],
  pathColors: ['#F97316', '#A855F7', '#06B6D4'],
});

function v1Document(): PlanDocument {
  const layer = createLayer({ name: '参考轨迹', track: threePaths(), color: '#F97316' });
  const v1Layer = { ...layer, track: threePaths(), legs: undefined, groupId: undefined };
  const doc = createDocument('迁移测试');
  return {
    ...doc,
    layers: [v1Layer],
    schemaVersion: undefined,
    groups: undefined,
  };
}

function migratedDocument(): PlanDocument {
  return normalizeDocument(v1Document());
}

describe('v2 document migration', () => {
  it('backfills stable path ids and default metadata without touching content', () => {
    const before = v1Document();
    const after = normalizeDocument(before);
    const layer = after.layers[0];
    const track = layer.track;

    expect(after.schemaVersion).toBe(2);
    expect(track.pathIds).toHaveLength(3);
    expect(new Set(track.pathIds).size).toBe(3);
    expect(track.pathColors).toEqual(before.layers[0].track.pathColors);
    expect(track.segments).toHaveLength(3);
    expect(layer.locked).toBe(before.layers[0].locked);
    expect(layer.opacity).toBe(before.layers[0].opacity);
    expect(layer.legs).toEqual([]);
    expect(track.pathMeta && Object.keys(track.pathMeta)).toHaveLength(3);
    track.pathIds?.forEach((id, index) => {
      expect(track.pathMeta?.[id]).toEqual({
        name: `路径 ${index + 1}`,
        visible: true,
        locked: false,
        legId: null,
      });
    });
  });

  it('is idempotent and keeps existing ids and metadata', () => {
    const first = migratedDocument();
    const second = normalizeDocument(first);
    expect(second).toBe(first);

    const third = normalizeDocument(second);
    expect(third).toBe(second);
    expect(third.layers[0].track.pathIds).toEqual(first.layers[0].track.pathIds);
  });

  it('repairs duplicate ids but preserves custom names', () => {
    const doc = migratedDocument();
    const track = doc.layers[0].track;
    const ids = track.pathIds!;
    const duplicate = { ...track, pathIds: [ids[0], ids[0], ids[2]] };
    const meta = { ...track.pathMeta, [ids[1]]: { ...track.pathMeta![ids[1]], name: '自定义路径' } };
    const custom = {
      ...doc,
      layers: [{ ...doc.layers[0], track: { ...duplicate, pathMeta: meta } }],
    };

    const normalized = normalizeDocument(custom);
    const nextIds = normalized.layers[0].track.pathIds!;
    expect(new Set(nextIds).size).toBe(3);
    expect(nextIds[0]).toBe(ids[0]);
    expect(nextIds[2]).toBe(ids[2]);
    expect(normalized.layers[0].track.pathMeta?.[ids[0]].name).toBe('路径 1');
  });

  it('normalizes groups, legs and dangling references', () => {
    const doc = migratedDocument();
    const layer = doc.layers[0];
    const track = layer.track;
    const firstId = track.pathIds![0];
    const legId = 'leg-keep';
    const groups = [
      {
        id: 'group-1',
        name: '',
        collapsed: false,
        visible: true,
        locked: false,
        opacity: 0,
      },
      {
        id: 'group-1',
        name: '重复组',
        collapsed: false,
        visible: true,
        locked: false,
        opacity: 1,
      },
      {
        id: 'group-2',
        name: '参考',
        collapsed: true,
        visible: false,
        locked: true,
        opacity: 0.5,
      },
    ] as LayerGroup[];
    const legs = [
      { id: legId, name: '' },
      { id: legId, name: '重复行程段' },
      { id: 'leg-2', name: '第二天' },
    ] as ItineraryLeg[];
    const custom: PlanDocument = {
      ...doc,
      groups,
      layers: [
        {
          ...layer,
          groupId: 'missing-group',
          legs,
          track: {
            ...track,
            pathMeta: {
              ...track.pathMeta!,
              [firstId]: { ...track.pathMeta![firstId], legId: 'missing-leg' },
            },
          },
        },
      ],
    };

    const normalized = normalizeDocument(custom);
    const nextTrack = normalized.layers[0].track;
    expect(normalized.groups).toHaveLength(2);
    expect(normalized.groups?.[0]).toMatchObject({ id: 'group-1', name: '未命名分组', opacity: 0.1 });
    expect(normalized.layers[0].groupId).toBeNull();
    expect(normalized.layers[0].legs).toHaveLength(2);
    expect(normalized.layers[0].legs?.[0]).toEqual({ id: legId, name: '未命名行程段' });
    expect(nextTrack.pathMeta?.[firstId].legId).toBeNull();
  });
});

describe('path metadata helpers', () => {
  const track = (): Track => ensurePathData(threePaths());

  it('updates name, visibility, lock and leg id', () => {
    const base = track();
    const id = base.pathIds![0];
    const renamed = setPathVisible(setPathLocked(base, 0, true), 0, false);
    expect(pathMetaAt(renamed, 0)).toMatchObject({ visible: false, locked: true, legId: null });
    expect(renamed.pathMeta?.[id].name).toBe('路径 1');
    const assigned = setPathLeg(renamed, 0, 'leg-day-1');
    expect(pathMetaAt(assigned, 0)?.legId).toBe('leg-day-1');
  });

  it('reorders segments, colors and ids together', () => {
    const base = track();
    const moved = movePathOrder(base, 0, 2);
    expect(moved.segments[2]).toEqual(base.segments[0]);
    expect(moved.pathColors?.[2]).toBe('#F97316');
    expect(moved.pathIds?.[2]).toBe(base.pathIds?.[0]);
    expect(pathMetaAt(moved, 2)?.name).toBe('路径 1');
    expect(pathMetaAt(moved, 0)?.name).toBe('路径 2');
  });

  it('removes path metadata with the path', () => {
    const base = track();
    const removed = removePath(base, 1);
    expect(removed.segments).toHaveLength(2);
    expect(removed.pathIds).toHaveLength(2);
    expect(removed.pathIds).not.toContain(base.pathIds?.[1]);
  });

  it('duplicates a track with fresh ids but copied names', () => {
    const base = track();
    const copy = duplicateTrack(base);
    expect(new Set(copy.pathIds).size).toBe(3);
    copy.pathIds?.forEach((id) => expect(base.pathIds).not.toContain(id));
    expect(pathMetaAt(copy, 0)?.name).toBe('路径 1');
  });
});

describe('track operations keep path metadata', () => {
  it('keeps the remaining path ids after range deletion', () => {
    const base = ensurePathData(threePaths());
    const deleted = deleteSelection(base, [
      { segment: 1, index: 0 },
      { segment: 1, index: 1 },
    ]);
    expect(deleted.segments).toHaveLength(2);
    expect(deleted.pathIds?.[0]).toBe(base.pathIds?.[0]);
    expect(deleted.pathIds?.[1]).toBe(base.pathIds?.[2]);
    expect(deleted.pathMeta?.[base.pathIds![1]]).toBeUndefined();
  });

  it('splits the cut path into two ids and keeps later ids', () => {
    const base = ensurePathData(threePaths());
    const { first, second } = splitTrack(base, { segment: 0, index: 1 });
    expect(first.pathIds?.[0]).toBe(base.pathIds?.[0]);
    expect(second.pathIds?.[0]).not.toBe(base.pathIds?.[0]);
    expect(second.pathIds?.[1]).toBe(base.pathIds?.[1]);
    expect(second.pathIds?.[2]).toBe(base.pathIds?.[2]);
    expect(first.pathMeta?.[first.pathIds![0]]).toBeTruthy();
    expect(second.pathMeta?.[second.pathIds![0]]).toBeTruthy();
  });

  it('reverses path order and direction together', () => {
    const base = ensurePathData(threePaths());
    const reversed = reverseTrack(base);
    expect(reversed.pathIds).toEqual([...base.pathIds!].reverse());
    expect(reversed.segments[0]).toEqual([...base.segments[2]].reverse());
    expect(pathMetaAt(reversed, 0)?.name).toBe('路径 3');
  });

  it('keeps the base metadata when merging overlapping paths', () => {
    const base: Track = ensurePathData({
      segments: [
        [point(30, 120), point(30.001, 120)],
        [point(30.001, 120), point(30.002, 120)],
      ],
      pathColors: ['#F97316', '#A855F7'],
    });
    const merged = mergeCoincidentPaths(base);
    expect(merged.track.segments).toHaveLength(1);
    expect(merged.track.pathIds).toEqual([base.pathIds![0]]);
    expect(merged.track.pathMeta?.[base.pathIds![1]]).toBeUndefined();
  });

  it('reports interior attachments as fork paths', () => {
    const base: Track = {
      segments: [
        [point(30, 120), point(30.001, 120), point(30.002, 120)],
        [point(30.001, 120), point(30.001, 120.001)],
      ],
    };
    const result = checkPaths(base);
    expect(result.pathCount).toBe(2);
    expect(result.forkCount).toBe(1);
  });

  it('computes per-path point, distance and gain stats', () => {
    const base = ensurePathData({
      segments: [[point(30, 120, 100), point(30.001, 120, 120)]],
    });
    const stats = pathStats(base, 0);
    expect(stats.pointCount).toBe(2);
    expect(stats.distanceMeters).toBeGreaterThan(100);
    expect(stats.elevationGainMeters).toBe(20);
    expect(pathStats(base, 1)).toMatchObject({ pointCount: 0, distanceMeters: 0, elevationGainMeters: 0 });
  });

  it('creates id and metadata for a newly drawn path', () => {
    const base = ensurePathData(threePaths());
    const appended = appendNewSegment(base, [point(31, 121), point(31.001, 121.001)]);
    expect(appended.pathIds).toHaveLength(4);
    expect(pathMetaAt(appended, 3)?.name).toBe('路径 4');
  });
});

describe('layer creation', () => {
  it('assigns path ids on import and fresh path ids on duplicate', () => {
    const doc = migrateForLayer();
    const source = doc.layers[0];
    expect(source.track.pathIds).toHaveLength(3);
    const copyDoc = duplicateLayer(doc, source.id);
    const copy = copyDoc.layers[0];
    expect(copy.track.pathIds).toHaveLength(3);
    expect(copy.track.pathIds?.some((id) => source.track.pathIds?.includes(id))).toBe(false);
    expect(pathMetaAt(copy.track, 0)?.name).toBe('路径 1');
  });
});

function migrateForLayer(): PlanDocument {
  const layer = createLayer({ name: '计划', track: threePaths(), color: '#F97316' });
  return addLayer(createDocument('图层测试'), layer);
}
