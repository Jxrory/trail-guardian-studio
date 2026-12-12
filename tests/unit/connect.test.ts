import { describe, expect, it } from 'vitest';
import { bestConnectEnds, connectPathPair, ensurePathData, isClosedSegment, pathMetaAt } from '../../src/domain/track';
import type { Track, TrackPoint } from '../../src/domain/types';

const point = (lat: number, lng = 120): TrackPoint => ({ lat, lng, ele: null, time: null });

function track(): Track {
  return ensurePathData({
    segments: [
      [point(30), point(30.001)],
      [point(30.004), point(30.003)],
    ],
    pathColors: ['#F97316', '#A855F7'],
  });
}

describe('path connection', () => {
  it('chooses the closest end pair and reverses the other path', () => {
    const base = track();
    const ends = bestConnectEnds(base, 0, 1);
    expect(ends).toMatchObject({ aEnd: 'end', bEnd: 'end', bPath: 1 });
    const result = connectPathPair(base, ends!);
    expect(result.merged).toBe(true);
    expect(result.track.segments).toHaveLength(1);
    expect(result.track.segments[0].map((item) => item.lat)).toEqual([30, 30.001, 30.003, 30.004]);
    expect(result.track.pathIds).toEqual([base.pathIds![0]]);
    expect(pathMetaAt(result.track, 0)?.name).toBe('路径 1');
    expect(result.track.pathMeta?.[base.pathIds![1]]).toBeUndefined();
  });

  it('dedupes coincident endpoints without adding a point', () => {
    const base = ensurePathData({
      segments: [
        [point(30), point(30.001)],
        [point(30.001), point(30.002)],
      ],
    });
    const result = connectPathPair(base, { aPath: 0, aEnd: 'end', bPath: 1, bEnd: 'start' });
    expect(result.track.segments[0].map((item) => item.lat)).toEqual([30, 30.001, 30.002]);
  });

  it('inserts connector points between distant endpoints', () => {
    const base = track();
    const connector = [point(30.0015), point(30.002)];
    const result = connectPathPair(base, { aPath: 0, aEnd: 'end', bPath: 1, bEnd: 'end' }, connector);
    expect(result.track.segments[0].map((item) => item.lat)).toEqual([
      30,
      30.001,
      30.0015,
      30.002,
      30.003,
      30.004,
    ]);
  });

  it('closes the two ends of one path', () => {
    const base = ensurePathData({ segments: [[point(30), point(30.001), point(30.002)]] });
    const result = connectPathPair(base, { aPath: 0, aEnd: 'start', bPath: 0, bEnd: 'end' });
    const segment = result.track.segments[0];
    expect(result.closed).toBe(true);
    expect(isClosedSegment(segment)).toBe(true);
    expect(segment[0]).toMatchObject({ lat: 30, lng: 120 });
    expect(segment.at(-1)).toMatchObject({ lat: 30, lng: 120 });
    expect(result.track.pathIds).toEqual(base.pathIds);
  });
});
