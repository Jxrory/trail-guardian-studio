import {
  distanceMeters,
  elevationGainMeters,
  interpolatePoint,
  simplifySegment,
  trackDistanceMeters,
} from './geo';
import type {
  CutPoint,
  DrawAnchor,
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

export interface OpenEnd {
  segment: number;
  end: 'start' | 'end';
  point: TrackPoint;
}

export interface PathMergeResult {
  track: Track;
  merges: number;
}

export interface DrawnPathResult extends PathMergeResult {
  closed: boolean;
}

export interface PathCheckResult {
  pathCount: number;
  orphanPointCount: number;
  independentPathCount: number;
}

export const PATH_POINT_TOLERANCE_METERS = 1;

function sameCoordinate(a: TrackPoint, b: TrackPoint): boolean {
  return distanceMeters(a, b) <= PATH_POINT_TOLERANCE_METERS;
}

/** A path whose first and last points coincide has no head/tail for continuation. */
export function isClosedSegment(segment: TrackSegment): boolean {
  return segment.length >= 2 && sameCoordinate(segment[0], segment[segment.length - 1]);
}

export function trackOpenEnds(track: Track): OpenEnd[] {
  const ends: OpenEnd[] = [];
  track.segments.forEach((segment, index) => {
    if (segment.length === 0 || isClosedSegment(segment)) return;
    ends.push({ segment: index, end: 'start', point: segment[0] });
    if (segment.length > 1) {
      ends.push({ segment: index, end: 'end', point: segment[segment.length - 1] });
    }
  });
  return ends;
}

/** Continue an existing path from one of its ends, de-duplicating the anchor point. */
export function continueFromAnchor(
  track: Track,
  points: TrackPoint[],
  anchor: Pick<DrawAnchor, 'segment' | 'end'>,
): Track {
  const next = cloneTrack(track);
  if (points.length < 2) return next;
  const segment = next.segments[anchor.segment];
  if (!segment || segment.length === 0) return next;

  const anchorPoint = anchor.end === 'start' ? segment[0] : segment[segment.length - 1];
  const draft = points.map((point) => ({ ...point }));
  if (sameCoordinate(draft[0], anchorPoint)) draft.shift();
  if (draft.length === 0) return next;

  if (anchor.end === 'end') {
    segment.push(...draft);
  } else {
    segment.unshift(...draft.reverse());
  }
  return next;
}

/** Add a disconnected new path to the current layer. */
export function appendNewSegment(track: Track, points: TrackPoint[]): Track {
  const next = cloneTrack(track);
  if (points.length >= 2) next.segments.push(points.map((point) => ({ ...point })));
  return next;
}

function mergePathPair(
  base: TrackSegment,
  other: TrackSegment,
  baseSide: 'start' | 'end',
  otherSide: 'start' | 'end',
): TrackSegment {
  if (baseSide === 'end') {
    const tail = otherSide === 'start' ? other : [...other].reverse();
    return [...base, ...tail.slice(1)];
  }
  const head = otherSide === 'start' ? [...other].reverse() : other;
  return [...head, ...base.slice(1)];
}

/** Merge every pair of open paths whose endpoints touch. Interior attachments stay separate. */
export function mergeCoincidentPaths(track: Track, toleranceMeters = PATH_POINT_TOLERANCE_METERS): PathMergeResult {
  const next = cloneTrack(track);
  let merges = 0;
  let changed = true;
  const touches = (a: TrackPoint, b: TrackPoint) => distanceMeters(a, b) <= toleranceMeters;

  while (changed) {
    changed = false;
    outer: for (let index = 0; index < next.segments.length; index += 1) {
      const base = next.segments[index];
      if (base.length < 2 || isClosedSegment(base)) continue;
      for (let otherIndex = index + 1; otherIndex < next.segments.length; otherIndex += 1) {
        const other = next.segments[otherIndex];
        if (other.length < 2 || isClosedSegment(other)) continue;

        const baseHead = base[0];
        const baseTail = base[base.length - 1];
        const otherHead = other[0];
        const otherTail = other[other.length - 1];
        let merged: TrackSegment | null = null;
        if (touches(baseTail, otherHead)) merged = mergePathPair(base, other, 'end', 'start');
        else if (touches(baseTail, otherTail)) merged = mergePathPair(base, other, 'end', 'end');
        else if (touches(baseHead, otherHead)) merged = mergePathPair(base, other, 'start', 'start');
        else if (touches(baseHead, otherTail)) merged = mergePathPair(base, other, 'start', 'end');

        if (merged) {
          next.segments[index] = merged;
          next.segments.splice(otherIndex, 1);
          merges += 1;
          changed = true;
          break outer;
        }
      }
    }
  }
  return { track: next, merges };
}

/** Apply a drawn path, extending a head/tail anchor or adding a new path, then merge the clicked end anchor. */
export function applyDrawnPath(
  track: Track,
  points: TrackPoint[],
  anchor: Pick<DrawAnchor, 'segment' | 'end'> | null,
  endAnchor: Pick<DrawAnchor, 'segment' | 'end'> | null = null,
): DrawnPathResult {
  let next = cloneTrack(track);
  let pathIndex: number;
  if (anchor) {
    next = continueFromAnchor(next, points, anchor);
    pathIndex = anchor.segment;
  } else {
    next = appendNewSegment(next, points);
    pathIndex = next.segments.length - 1;
  }

  let closed = next.segments[pathIndex] ? isClosedSegment(next.segments[pathIndex]) : false;
  let merges = 0;
  if (endAnchor && endAnchor.segment !== pathIndex) {
    const base = next.segments[pathIndex];
    const other = next.segments[endAnchor.segment];
    if (base && other && base.length >= 2 && other.length >= 2 && !isClosedSegment(base) && !isClosedSegment(other)) {
      const baseSide: 'start' | 'end' = anchor ? (anchor.end === 'end' ? 'end' : 'start') : 'end';
      const merged = mergePathPair(base, other, baseSide, endAnchor.end);
      next.segments[pathIndex] = merged;
      next.segments.splice(endAnchor.segment, 1);
      if (endAnchor.segment < pathIndex) pathIndex -= 1;
      merges = 1;
      closed = isClosedSegment(merged);
    }
  }

  return { track: next, merges, closed };
}

/** Paste a whole path and merge it with any path endpoints it touches; never insert straight lines. */
export function mergePastedPath(track: Track, points: TrackPoint[]): PathMergeResult {
  const next = appendNewSegment(track, points);
  let pathIndex = next.segments.length - 1;
  if (pathIndex < 0 || next.segments[pathIndex].length < 2) return { track: next, merges: 0 };

  let merges = 0;
  let changed = true;
  while (changed) {
    changed = false;
    const path = next.segments[pathIndex];
    if (!path || path.length < 2 || isClosedSegment(path)) break;
    for (let otherIndex = 0; otherIndex < next.segments.length; otherIndex += 1) {
      if (otherIndex === pathIndex) continue;
      const other = next.segments[otherIndex];
      if (other.length < 2 || isClosedSegment(other)) continue;
      const head = path[0];
      const tail = path[path.length - 1];
      const otherHead = other[0];
      const otherTail = other[other.length - 1];
      let merged: TrackSegment | null = null;
      if (distanceMeters(head, otherHead) <= PATH_POINT_TOLERANCE_METERS) {
        merged = mergePathPair(path, other, 'start', 'start');
      } else if (distanceMeters(head, otherTail) <= PATH_POINT_TOLERANCE_METERS) {
        merged = mergePathPair(path, other, 'start', 'end');
      } else if (distanceMeters(tail, otherHead) <= PATH_POINT_TOLERANCE_METERS) {
        merged = mergePathPair(path, other, 'end', 'start');
      } else if (distanceMeters(tail, otherTail) <= PATH_POINT_TOLERANCE_METERS) {
        merged = mergePathPair(path, other, 'end', 'end');
      }
      if (merged) {
        next.segments[pathIndex] = merged;
        next.segments.splice(otherIndex, 1);
        if (otherIndex < pathIndex) pathIndex -= 1;
        merges += 1;
        changed = true;
        break;
      }
    }
  }
  return { track: next, merges };
}

/** Check the layer's path structure for the explicit check button and export warnings. */
export function checkPaths(track: Track): PathCheckResult {
  const paths = track.segments.filter((segment) => segment.length >= 2);
  const orphanPointCount = track.segments.reduce(
    (total, segment) => total + (segment.length === 1 ? 1 : 0),
    0,
  );

  let independentPathCount = 0;
  if (paths.length > 1) {
    for (let index = 0; index < paths.length; index += 1) {
      const current = paths[index];
      const head = current[0];
      const tail = current[current.length - 1];
      const touchesAnother = paths.some((other, otherIndex) => {
        if (otherIndex === index) return false;
        const otherHead = other[0];
        const otherTail = other[other.length - 1];
        return (
          distanceMeters(head, otherHead) <= PATH_POINT_TOLERANCE_METERS ||
          distanceMeters(head, otherTail) <= PATH_POINT_TOLERANCE_METERS ||
          distanceMeters(tail, otherHead) <= PATH_POINT_TOLERANCE_METERS ||
          distanceMeters(tail, otherTail) <= PATH_POINT_TOLERANCE_METERS
        );
      });
      if (!touchesAnother) independentPathCount += 1;
    }
  }

  return { pathCount: paths.length, orphanPointCount, independentPathCount };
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
