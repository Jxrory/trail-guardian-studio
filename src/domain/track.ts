import {
  distanceMeters,
  elevationGainMeters,
  interpolatePoint,
  simplifySegment,
  trackDistanceMeters,
} from './geo';
import type {
  CutPoint,
  LayerStats,
  Selection,
  Track,
  TrackLayer,
  TrackPoint,
  TrackSegment,
  VertexRef,
} from './types';

export function emptyTrack(): Track {
  return { segments: [] };
}

export function allPoints(track: Track): TrackPoint[] {
  return track.segments.flat();
}

export function cloneTrack(track: Track): Track {
  return {
    segments: track.segments.map((segment) => segment.map((point) => ({ ...point }))),
  };
}

export function layerStats(layer: TrackLayer): LayerStats {
  const points = allPoints(layer.track);
  const times = points
    .map((point) => point.time)
    .filter((time): time is number => time !== null)
    .sort((a, b) => a - b);
  return {
    pointCount: points.length,
    segmentCount: layer.track.segments.length,
    distanceMeters: trackDistanceMeters(layer.track.segments),
    elevationGainMeters: elevationGainMeters(layer.track.segments),
    startTime: times.length > 0 ? times[0] : null,
    endTime: times.length > 0 ? times[times.length - 1] : null,
  };
}

export function refEquals(a: VertexRef, b: VertexRef): boolean {
  return a.segment === b.segment && a.index === b.index;
}

export function refKey(ref: VertexRef): string {
  return `${ref.segment}:${ref.index}`;
}

export function uniqueSortedRefs(vertices: VertexRef[]): VertexRef[] {
  const seen = new Set<string>();
  const unique: VertexRef[] = [];
  for (const vertex of vertices) {
    const key = refKey(vertex);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(vertex);
  }
  return unique.sort((a, b) => (a.segment === b.segment ? a.index - b.index : a.segment - b.segment));
}

export function selectionFromRange(layerId: string, segment: number, start: number, end: number): Selection {
  const low = Math.min(start, end);
  const high = Math.max(start, end);
  const vertices: VertexRef[] = [];
  for (let index = low; index <= high; index += 1) vertices.push({ segment, index });
  return { layerId, vertices };
}

export function isContiguousRange(vertices: VertexRef[]): boolean {
  const sorted = uniqueSortedRefs(vertices);
  if (sorted.length === 0) return false;
  if (sorted.some((vertex) => vertex.segment !== sorted[0].segment)) return false;
  return sorted[sorted.length - 1].index - sorted[0].index + 1 === sorted.length;
}

export function deleteSelection(track: Track, vertices: VertexRef[]): Track {
  const sorted = uniqueSortedRefs(vertices);
  if (sorted.length === 0) return cloneTrack(track);
  const grouped = new Map<number, Set<number>>();
  for (const vertex of sorted) {
    const set = grouped.get(vertex.segment) ?? new Set<number>();
    set.add(vertex.index);
    grouped.set(vertex.segment, set);
  }
  const segments: TrackSegment[] = [];
  track.segments.forEach((segment, segmentIndex) => {
    const removed = grouped.get(segmentIndex);
    if (!removed) {
      segments.push(segment.map((point) => ({ ...point })));
      return;
    }
    const kept = segment.filter((_, index) => !removed.has(index)).map((point) => ({ ...point }));
    if (kept.length >= 2) segments.push(kept);
  });
  return { segments };
}

export function moveVertex(track: Track, ref: VertexRef, lat: number, lng: number): Track {
  return {
    segments: track.segments.map((segment, segmentIndex) =>
      segment.map((point, pointIndex) => {
        if (segmentIndex !== ref.segment || pointIndex !== ref.index) return { ...point };
        return { ...point, lat, lng };
      }),
    ),
  };
}

export function insertVertex(track: Track, ref: VertexRef, point: TrackPoint): Track {
  return {
    segments: track.segments.map((segment, segmentIndex) => {
      if (segmentIndex !== ref.segment) return segment.map((item) => ({ ...item }));
      const next = segment.map((item) => ({ ...item }));
      next.splice(ref.index, 0, point);
      return next;
    }),
  };
}

export function pointAtFraction(segment: TrackSegment, index: number, fraction: number): TrackPoint | null {
  if (index < 0 || index >= segment.length) return null;
  if (fraction <= 0 || index === segment.length - 1) return { ...segment[index] };
  const next = segment[index + 1];
  if (!next) return { ...segment[index] };
  return interpolatePoint(segment[index], next, fraction);
}

export function insertPointAtFraction(track: Track, segmentIndex: number, index: number, fraction: number): Track | null {
  const segment = track.segments[segmentIndex];
  if (!segment) return null;
  const point = pointAtFraction(segment, index, fraction);
  if (!point) return null;
  return insertVertex(track, { segment: segmentIndex, index: index + 1 }, point);
}

export function splitTrack(track: Track, ref: VertexRef): { first: Track; second: Track } {
  const before: TrackSegment[] = [];
  const after: TrackSegment[] = [];
  let splitSegmentDone = false;
  track.segments.forEach((segment, segmentIndex) => {
    if (splitSegmentDone) {
      after.push(segment.map((point) => ({ ...point })));
      return;
    }
    if (segmentIndex < ref.segment) {
      before.push(segment.map((point) => ({ ...point })));
      return;
    }
    if (segmentIndex > ref.segment) {
      splitSegmentDone = true;
      after.push(segment.map((point) => ({ ...point })));
      return;
    }
    const cut = Math.min(segment.length - 1, Math.max(0, ref.index));
    before.push(segment.slice(0, cut + 1).map((point) => ({ ...point })));
    after.push(segment.slice(cut).map((point) => ({ ...point })));
    splitSegmentDone = true;
  });
  return {
    first: { segments: before.filter((segment) => segment.length >= 2) },
    second: { segments: after.filter((segment) => segment.length >= 2) },
  };
}

export function reverseTrack(track: Track): Track {
  return {
    segments: [...track.segments]
      .reverse()
      .map((segment) => [...segment].reverse().map((point) => ({ ...point }))),
  };
}

export function simplifyTrack(track: Track, toleranceMeters: number): Track {
  return {
    segments: track.segments
      .map((segment) => simplifySegment(segment, toleranceMeters).map((point) => ({ ...point })))
      .filter((segment) => segment.length >= 2),
  };
}

export interface SegmentGap {
  fromSegment: number;
  toSegment: number;
  distanceMeters: number;
}

export function joinSegments(track: Track, maxGapMeters: number, force = false): { track: Track; gaps: SegmentGap[] } {
  const gaps: SegmentGap[] = [];
  const merged: TrackSegment[] = [];
  for (const segment of track.segments) {
    if (segment.length < 2) continue;
    const previous = merged[merged.length - 1];
    if (!previous) {
      merged.push(segment.map((point) => ({ ...point })));
      continue;
    }
    const gap = distanceMeters(previous[previous.length - 1], segment[0]);
    if (gap <= maxGapMeters || force) {
      previous.push(...segment.map((point) => ({ ...point })));
      gaps.push({ fromSegment: merged.length - 1, toSegment: merged.length - 1, distanceMeters: gap });
    } else {
      gaps.push({ fromSegment: merged.length - 1, toSegment: merged.length, distanceMeters: gap });
      merged.push(segment.map((point) => ({ ...point })));
    }
  }
  return { track: { segments: merged }, gaps };
}

export function calculateGaps(track: Track): SegmentGap[] {
  const gaps: SegmentGap[] = [];
  for (let index = 1; index < track.segments.length; index += 1) {
    const previous = track.segments[index - 1];
    const current = track.segments[index];
    if (previous.length === 0 || current.length === 0) continue;
    gaps.push({
      fromSegment: index - 1,
      toSegment: index,
      distanceMeters: distanceMeters(previous[previous.length - 1], current[0]),
    });
  }
  return gaps;
}

export function appendPoints(track: Track, points: TrackPoint[], at: 'start' | 'end'): Track {
  if (points.length === 0) return cloneTrack(track);
  const next = cloneTrack(track);
  if (next.segments.length === 0) {
    next.segments.push(points.map((point) => ({ ...point })));
    return next;
  }
  if (at === 'end') {
    const last = next.segments[next.segments.length - 1];
    last.push(...points.map((point) => ({ ...point })));
    return next;
  }
  const first = next.segments[0];
  first.unshift(...[...points].reverse().map((point) => ({ ...point })));
  return next;
}

export function appendSegments(track: Track, segments: TrackSegment[], at: 'start' | 'end'): Track {
  const valid = segments.filter((segment) => segment.length >= 2);
  if (valid.length === 0) return cloneTrack(track);
  if (at === 'end') {
    let result = cloneTrack(track);
    for (const segment of valid) result = appendPoints(result, segment, 'end');
    return result;
  }
  let result = cloneTrack(track);
  for (const segment of [...valid].reverse()) result = appendPoints(result, segment, 'start');
  return result;
}

export function extractSegmentRange(segment: TrackSegment, from: CutPoint, to: CutPoint): TrackSegment {
  if (segment.length < 2) return [];
  const fromIndex = Math.max(0, Math.min(segment.length - 1, from.index));
  const toIndex = Math.max(0, Math.min(segment.length - 1, to.index));
  const start = pointAtFraction(segment, fromIndex, from.fraction) ?? segment[fromIndex];
  const end = pointAtFraction(segment, toIndex, to.fraction) ?? segment[toIndex];
  const forward = fromIndex < toIndex || (fromIndex === toIndex && from.fraction <= to.fraction);
  if (fromIndex === toIndex && from.fraction === to.fraction) return [{ ...start }];
  const points: TrackSegment = [{ ...start }];
  if (forward) {
    const lower = fromIndex + 1;
    const upper = toIndex - (to.fraction > 0 ? 0 : 1);
    for (let index = lower; index <= upper; index += 1) points.push({ ...segment[index] });
  } else {
    const upper = fromIndex - (from.fraction > 0 ? 0 : 1);
    const lower = toIndex + 1;
    for (let index = upper; index >= lower; index -= 1) points.push({ ...segment[index] });
  }
  points.push({ ...end });
  return points;
}

export function contiguousSelection(
  track: Track,
  selection: Selection | null,
): { segment: number; start: number; end: number } | null {
  if (!selection || selection.vertices.length === 0) return null;
  const sorted = uniqueSortedRefs(selection.vertices);
  if (sorted.some((vertex) => vertex.segment !== sorted[0].segment)) return null;
  if (sorted[sorted.length - 1].index - sorted[0].index + 1 !== sorted.length) return null;
  if (!track.segments[sorted[0].segment]) return null;
  return {
    segment: sorted[0].segment,
    start: sorted[0].index,
    end: sorted[sorted.length - 1].index,
  };
}

export function cutPointFromVertex(vertex: VertexRef): CutPoint {
  return { segment: vertex.segment, index: vertex.index, fraction: 0 };
}

export interface ProfilePoint {
  distance: number;
  ele: number | null;
  time: number | null;
  lat: number;
  lng: number;
  index: number;
}

export interface ProfileSegment {
  points: ProfilePoint[];
  startDistance: number;
}

export function buildProfile(track: Track): ProfileSegment[] {
  let total = 0;
  return track.segments
    .filter((segment) => segment.length > 0)
    .map((segment) => {
      const startDistance = total;
      const points: ProfilePoint[] = [];
      segment.forEach((point, index) => {
        if (index > 0) total += distanceMeters(segment[index - 1], point);
        points.push({
          distance: total,
          ele: point.ele,
          time: point.time,
          lat: point.lat,
          lng: point.lng,
          index,
        });
      });
      return { points, startDistance };
    });
}
