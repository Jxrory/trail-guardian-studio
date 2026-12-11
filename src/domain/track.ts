import { LAYER_COLORS } from './constants';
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
  return { segments: [], pathColors: [] };
}

function baseColorIndex(baseColor: string): number {
  const index = LAYER_COLORS.indexOf(baseColor);
  return index >= 0 ? index : 0;
}

/** Fill missing path colors from a deterministic palette anchored on the layer color. */
export function assignPathColors(track: Track, baseColor: string): Track {
  const start = baseColorIndex(baseColor);
  const colors: string[] = [];
  for (let index = 0; index < track.segments.length; index += 1) {
    colors.push(track.pathColors?.[index] ?? LAYER_COLORS[(start + index) % LAYER_COLORS.length]);
  }
  return { ...track, pathColors: colors };
}

export function pathColorAt(track: Track, index: number, baseColor: string): string {
  return track.pathColors?.[index] ?? LAYER_COLORS[(baseColorIndex(baseColor) + index) % LAYER_COLORS.length];
}

/** Pick the first palette color not already used by this layer's paths. */
export function nextPathColor(track: Track, baseColor: string): string {
  const assigned = assignPathColors(track, baseColor);
  const used = new Set(assigned.pathColors ?? []);
  const start = baseColorIndex(baseColor);
  for (let offset = 0; offset < LAYER_COLORS.length; offset += 1) {
    const candidate = LAYER_COLORS[(start + offset) % LAYER_COLORS.length];
    if (!used.has(candidate)) return candidate;
  }
  return LAYER_COLORS[(start + track.segments.length) % LAYER_COLORS.length];
}

export function setPathColor(track: Track, index: number, color: string, baseColor = color): Track {
  const assigned = assignPathColors(track, baseColor);
  const colors = assigned.pathColors ? [...assigned.pathColors] : [];
  if (index < 0 || index >= colors.length) return assigned;
  colors[index] = color;
  return { ...assigned, pathColors: colors };
}

export function allPoints(track: Track): TrackPoint[] {
  return track.segments.flat();
}

export function cloneTrack(track: Track): Track {
  return {
    segments: track.segments.map((segment) => segment.map((point) => ({ ...point }))),
    pathColors: track.pathColors?.map((color) => color),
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
  const colors: string[] = [];
  const hasColors = Boolean(track.pathColors);
  track.segments.forEach((segment, segmentIndex) => {
    const removed = grouped.get(segmentIndex);
    const kept = removed
      ? segment.filter((_, index) => !removed.has(index)).map((point) => ({ ...point }))
      : segment.map((point) => ({ ...point }));
    if (kept.length >= 2) {
      segments.push(kept);
      if (hasColors) colors.push(track.pathColors?.[segmentIndex] ?? LAYER_COLORS[segmentIndex % LAYER_COLORS.length]);
    }
  });
  return hasColors ? { segments, pathColors: colors } : { segments };
}

export function moveVertex(track: Track, ref: VertexRef, lat: number, lng: number): Track {
  const next = cloneTrack(track);
  next.segments = next.segments.map((segment, segmentIndex) =>
    segment.map((point, pointIndex) => {
      if (segmentIndex !== ref.segment || pointIndex !== ref.index) return { ...point };
      return { ...point, lat, lng };
    }),
  );
  return next;
}

export function insertVertex(track: Track, ref: VertexRef, point: TrackPoint): Track {
  const next = cloneTrack(track);
  next.segments = next.segments.map((segment, segmentIndex) => {
    if (segmentIndex !== ref.segment) return segment;
    const updated = segment.map((item) => ({ ...item }));
    updated.splice(ref.index, 0, point);
    return updated;
  });
  return next;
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

/**
 * Insert interpolated points so no consecutive pair is farther apart than
 * `maxDistanceMeters`. Existing points are never moved; long segments are
 * split into equal parts.
 */
export function subdivideLongSegments(
  track: Track,
  maxDistanceMeters: number,
): { track: Track; inserted: number } {
  const limit = Math.max(1, maxDistanceMeters);
  let inserted = 0;
  const segments = track.segments.map((segment) => {
    if (segment.length < 2) return segment.map((point) => ({ ...point }));
    const result: TrackSegment = [{ ...segment[0] }];
    for (let index = 1; index < segment.length; index += 1) {
      const from = segment[index - 1];
      const to = segment[index];
      const steps = Math.ceil(distanceMeters(from, to) / limit);
      for (let step = 1; step < steps; step += 1) {
        result.push(interpolatePoint(from, to, step / steps));
        inserted += 1;
      }
      result.push({ ...to });
    }
    return result;
  });
  return {
    track: { segments, pathColors: track.pathColors?.map((color) => color) },
    inserted,
  };
}

export function splitTrack(track: Track, ref: VertexRef): { first: Track; second: Track } {
  const before: TrackSegment[] = [];
  const after: TrackSegment[] = [];
  const beforeColors: string[] = [];
  const afterColors: string[] = [];
  const hasColors = Boolean(track.pathColors);
  const colorOf = (index: number) => track.pathColors?.[index] ?? LAYER_COLORS[index % LAYER_COLORS.length];
  let splitSegmentDone = false;
  track.segments.forEach((segment, segmentIndex) => {
    if (splitSegmentDone) {
      after.push(segment.map((point) => ({ ...point })));
      if (hasColors) afterColors.push(colorOf(segmentIndex));
      return;
    }
    if (segmentIndex < ref.segment) {
      before.push(segment.map((point) => ({ ...point })));
      if (hasColors) beforeColors.push(colorOf(segmentIndex));
      return;
    }
    if (segmentIndex > ref.segment) {
      splitSegmentDone = true;
      after.push(segment.map((point) => ({ ...point })));
      if (hasColors) afterColors.push(colorOf(segmentIndex));
      return;
    }
    const cut = Math.min(segment.length - 1, Math.max(0, ref.index));
    const firstPart = segment.slice(0, cut + 1).map((point) => ({ ...point }));
    const secondPart = segment.slice(cut).map((point) => ({ ...point }));
    if (firstPart.length >= 2) {
      before.push(firstPart);
      if (hasColors) beforeColors.push(colorOf(segmentIndex));
    }
    if (secondPart.length >= 2) {
      after.push(secondPart);
      if (hasColors) afterColors.push(colorOf(segmentIndex));
    }
    splitSegmentDone = true;
  });
  return {
    first: hasColors ? { segments: before, pathColors: beforeColors } : { segments: before },
    second: hasColors ? { segments: after, pathColors: afterColors } : { segments: after },
  };
}

export function reverseTrack(track: Track): Track {
  return {
    segments: [...track.segments]
      .reverse()
      .map((segment) => [...segment].reverse().map((point) => ({ ...point }))),
    pathColors: track.pathColors ? [...track.pathColors].reverse() : undefined,
  };
}

export function simplifyTrack(track: Track, toleranceMeters: number): Track {
  const segments: TrackSegment[] = [];
  const colors: string[] = [];
  const hasColors = Boolean(track.pathColors);
  track.segments.forEach((segment, index) => {
    const simplified = simplifySegment(segment, toleranceMeters).map((point) => ({ ...point }));
    if (simplified.length >= 2) {
      segments.push(simplified);
      if (hasColors) colors.push(track.pathColors?.[index] ?? LAYER_COLORS[index % LAYER_COLORS.length]);
    }
  });
  return hasColors ? { segments, pathColors: colors } : { segments };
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
  gapCount: number;
  maxGapMeters: number;
  overlapCount: number;
}

export interface PathOverlap {
  aPath: number;
  bPath: number;
  kind: 'end' | 'contained';
  overlapPoints: number;
}

export interface PathGap {
  fromPath: number;
  fromEnd: 'start' | 'end';
  toPath: number;
  toEnd: 'start' | 'end';
  distanceMeters: number;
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
export function appendNewSegment(track: Track, points: TrackPoint[], color?: string): Track {
  const next = cloneTrack(track);
  if (points.length < 2) return next;
  next.segments.push(points.map((point) => ({ ...point })));
  if (next.pathColors) {
    next.pathColors.push(color ?? LAYER_COLORS[next.pathColors.length % LAYER_COLORS.length]);
  }
  return next;
}

function mergePathPair(
  base: TrackSegment,
  other: TrackSegment,
  baseSide: 'start' | 'end',
  otherSide: 'start' | 'end',
  dedupeJunction = true,
): TrackSegment {
  if (baseSide === 'end') {
    const tail = otherSide === 'start' ? other : [...other].reverse();
    return [...base, ...(dedupeJunction ? tail.slice(1) : tail)];
  }
  const head = otherSide === 'start' ? [...other].reverse() : other;
  return dedupeJunction ? [...head, ...base.slice(1)] : [...head, ...base];
}

/** Find the closest endpoint pair between each two open paths within the gap limit. */
export function findPathGaps(track: Track, maxGapMeters = 50): PathGap[] {
  const paths = track.segments
    .map((segment, index) => ({ segment, index }))
    .filter(({ segment }) => segment.length >= 2 && !isClosedSegment(segment));
  const gaps: PathGap[] = [];
  for (let a = 0; a < paths.length; a += 1) {
    for (let b = a + 1; b < paths.length; b += 1) {
      const A = paths[a];
      const B = paths[b];
      const pairs: Array<{
        fromEnd: 'start' | 'end';
        toEnd: 'start' | 'end';
        distanceMeters: number;
      }> = [
        { fromEnd: 'end', toEnd: 'start', distanceMeters: distanceMeters(A.segment.at(-1)!, B.segment[0]) },
        { fromEnd: 'end', toEnd: 'end', distanceMeters: distanceMeters(A.segment.at(-1)!, B.segment.at(-1)!) },
        { fromEnd: 'start', toEnd: 'start', distanceMeters: distanceMeters(A.segment[0], B.segment[0]) },
        { fromEnd: 'start', toEnd: 'end', distanceMeters: distanceMeters(A.segment[0], B.segment.at(-1)!) },
      ];
      const nearest = pairs.sort((left, right) => left.distanceMeters - right.distanceMeters)[0];
      if (nearest && nearest.distanceMeters <= maxGapMeters) {
        gaps.push({
          fromPath: A.index,
          fromEnd: nearest.fromEnd,
          toPath: B.index,
          toEnd: nearest.toEnd,
          distanceMeters: nearest.distanceMeters,
        });
      }
    }
  }
  return gaps.sort((left, right) => left.distanceMeters - right.distanceMeters);
}

function pointsMatch(a: TrackPoint, b: TrackPoint, toleranceMeters: number): boolean {
  return distanceMeters(a, b) <= toleranceMeters;
}

function reversedSegment(segment: TrackSegment): TrackSegment {
  return [...segment].reverse();
}

function suffixPrefixOverlap(
  first: TrackSegment,
  second: TrackSegment,
  toleranceMeters: number,
): number {
  const limit = Math.min(first.length, second.length);
  for (let count = limit; count >= 1; count -= 1) {
    let matches = true;
    for (let index = 0; index < count; index += 1) {
      if (!pointsMatch(first[first.length - count + index], second[index], toleranceMeters)) {
        matches = false;
        break;
      }
    }
    if (matches) return count;
  }
  return 0;
}

interface EndOverlapCandidate {
  merged: TrackSegment;
  overlapPoints: number;
  firstIsA: boolean;
  reversedA: boolean;
  reversedB: boolean;
}

function tryEndOverlap(
  a: TrackSegment,
  b: TrackSegment,
  toleranceMeters: number,
): EndOverlapCandidate | null {
  const options: Array<{
    first: TrackSegment;
    second: TrackSegment;
    firstIsA: boolean;
    reversedA: boolean;
    reversedB: boolean;
  }> = [
    { first: a, second: b, firstIsA: true, reversedA: false, reversedB: false },
    { first: a, second: reversedSegment(b), firstIsA: true, reversedA: false, reversedB: true },
    { first: reversedSegment(a), second: b, firstIsA: true, reversedA: true, reversedB: false },
    { first: reversedSegment(a), second: reversedSegment(b), firstIsA: true, reversedA: true, reversedB: true },
    { first: b, second: a, firstIsA: false, reversedA: false, reversedB: false },
    { first: b, second: reversedSegment(a), firstIsA: false, reversedA: true, reversedB: false },
    { first: reversedSegment(b), second: a, firstIsA: false, reversedA: false, reversedB: true },
    { first: reversedSegment(b), second: reversedSegment(a), firstIsA: false, reversedA: true, reversedB: true },
  ];

  let best: EndOverlapCandidate | null = null;
  for (const option of options) {
    const overlapPoints = suffixPrefixOverlap(option.first, option.second, toleranceMeters);
    if (overlapPoints === 0) continue;
    const candidate: EndOverlapCandidate = {
      merged: [...option.first, ...option.second.slice(overlapPoints)],
      overlapPoints,
      firstIsA: option.firstIsA,
      reversedA: option.reversedA,
      reversedB: option.reversedB,
    };
    if (
      !best ||
      candidate.overlapPoints > best.overlapPoints ||
      (candidate.overlapPoints === best.overlapPoints && !candidate.reversedA && best.reversedA) ||
      (candidate.overlapPoints === best.overlapPoints &&
        candidate.reversedA === best.reversedA &&
        !candidate.reversedB &&
        best.reversedB) ||
      (candidate.overlapPoints === best.overlapPoints &&
        candidate.reversedA === best.reversedA &&
        candidate.reversedB === best.reversedB &&
        candidate.firstIsA &&
        !best.firstIsA)
    ) {
      best = candidate;
    }
  }
  return best;
}

function isPathContained(short: TrackSegment, long: TrackSegment, toleranceMeters: number): boolean {
  if (short.length > long.length) return false;
  const orientations = [short, reversedSegment(short)];
  for (const candidate of orientations) {
    for (let start = 0; start <= long.length - candidate.length; start += 1) {
      let matches = true;
      for (let index = 0; index < candidate.length; index += 1) {
        if (!pointsMatch(candidate[index], long[start + index], toleranceMeters)) {
          matches = false;
          break;
        }
      }
      if (matches) return true;
    }
  }
  return false;
}

/** Find paths that overlap at their ends or are fully contained in another path. */
export function findPathOverlaps(track: Track, toleranceMeters = PATH_POINT_TOLERANCE_METERS): PathOverlap[] {
  const paths = track.segments
    .map((segment, index) => ({ segment, index }))
    .filter(({ segment }) => segment.length >= 2);
  const overlaps: PathOverlap[] = [];
  for (let a = 0; a < paths.length; a += 1) {
    for (let b = a + 1; b < paths.length; b += 1) {
      const A = paths[a];
      const B = paths[b];
      if (isPathContained(A.segment, B.segment, toleranceMeters)) {
        overlaps.push({ aPath: A.index, bPath: B.index, kind: 'contained', overlapPoints: A.segment.length });
        continue;
      }
      if (isPathContained(B.segment, A.segment, toleranceMeters)) {
        overlaps.push({ aPath: A.index, bPath: B.index, kind: 'contained', overlapPoints: B.segment.length });
        continue;
      }
      const overlap = tryEndOverlap(A.segment, B.segment, toleranceMeters);
      if (overlap) {
        overlaps.push({ aPath: A.index, bPath: B.index, kind: 'end', overlapPoints: overlap.overlapPoints });
      }
    }
  }
  return overlaps;
}

/** Merge end-overlapping or duplicate-contained paths, removing duplicate overlap points. */
export function mergeOverlappingPaths(track: Track, toleranceMeters = PATH_POINT_TOLERANCE_METERS): PathMergeResult {
  const next = cloneTrack(track);
  const colors = next.pathColors ? [...next.pathColors] : null;
  let merges = 0;
  let changed = true;

  while (changed) {
    changed = false;
    outer: for (let a = 0; a < next.segments.length; a += 1) {
      const A = next.segments[a];
      if (A.length < 2) continue;
      for (let b = a + 1; b < next.segments.length; b += 1) {
        const B = next.segments[b];
        if (B.length < 2) continue;

        if (isPathContained(A, B, toleranceMeters)) {
          next.segments.splice(a, 1);
          if (colors) colors.splice(a, 1);
          merges += 1;
          changed = true;
          break outer;
        }
        if (isPathContained(B, A, toleranceMeters)) {
          next.segments.splice(b, 1);
          if (colors) colors.splice(b, 1);
          merges += 1;
          changed = true;
          break outer;
        }

        const overlap = tryEndOverlap(A, B, toleranceMeters);
        if (overlap) {
          next.segments[a] = overlap.merged;
          next.segments.splice(b, 1);
          if (colors) colors.splice(b, 1);
          merges += 1;
          changed = true;
          break outer;
        }
      }
    }
  }

  return { track: colors ? { ...next, pathColors: colors } : next, merges };
}

/** Merge every pair of open paths whose endpoints touch. Interior attachments stay separate. */
export function mergeCoincidentPaths(track: Track, toleranceMeters = PATH_POINT_TOLERANCE_METERS): PathMergeResult {
  return mergeOverlappingPaths(track, toleranceMeters);
}

/** Merge endpoint pairs from nearest to farthest, capped by the gap limit. */
export function mergeNearbyPaths(track: Track, maxGapMeters = 50): PathMergeResult {
  const next = cloneTrack(track);
  const colors = next.pathColors ? [...next.pathColors] : null;
  let merges = 0;

  while (true) {
    let best: { baseIndex: number; otherIndex: number; baseSide: 'start' | 'end'; otherSide: 'start' | 'end'; distance: number } | null = null;
    const closed = next.segments.map((segment) => segment.length < 2 || isClosedSegment(segment));
    for (let baseIndex = 0; baseIndex < next.segments.length; baseIndex += 1) {
      if (closed[baseIndex]) continue;
      const base = next.segments[baseIndex];
      for (let otherIndex = baseIndex + 1; otherIndex < next.segments.length; otherIndex += 1) {
        if (closed[otherIndex]) continue;
        const other = next.segments[otherIndex];
        const pairs: Array<{ baseSide: 'start' | 'end'; otherSide: 'start' | 'end'; distance: number }> = [
          { baseSide: 'end', otherSide: 'start', distance: distanceMeters(base.at(-1)!, other[0]) },
          { baseSide: 'end', otherSide: 'end', distance: distanceMeters(base.at(-1)!, other.at(-1)!) },
          { baseSide: 'start', otherSide: 'start', distance: distanceMeters(base[0], other[0]) },
          { baseSide: 'start', otherSide: 'end', distance: distanceMeters(base[0], other.at(-1)!) },
        ];
        for (const pair of pairs) {
          if (pair.distance > maxGapMeters) continue;
          if (!best || pair.distance < best.distance) {
            best = { baseIndex, otherIndex, baseSide: pair.baseSide, otherSide: pair.otherSide, distance: pair.distance };
          }
        }
      }
    }
    if (!best) break;
    const base = next.segments[best.baseIndex];
    const other = next.segments[best.otherIndex];
    next.segments[best.baseIndex] = mergePathPair(
      base,
      other,
      best.baseSide,
      best.otherSide,
      best.distance <= PATH_POINT_TOLERANCE_METERS,
    );
    next.segments.splice(best.otherIndex, 1);
    if (colors) colors.splice(best.otherIndex, 1);
    merges += 1;
  }

  return { track: colors ? { ...next, pathColors: colors } : next, merges };
}

/** Apply a drawn path, extending a head/tail anchor or adding a new path, then merge the clicked end anchor. */
export function applyDrawnPath(
  track: Track,
  points: TrackPoint[],
  anchor: Pick<DrawAnchor, 'segment' | 'end'> | null,
  endAnchor: Pick<DrawAnchor, 'segment' | 'end'> | null = null,
  newColor?: string,
): DrawnPathResult {
  let next = cloneTrack(track);
  let pathIndex: number;
  if (anchor) {
    next = continueFromAnchor(next, points, anchor);
    pathIndex = anchor.segment;
  } else {
    next = appendNewSegment(next, points, newColor);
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
      if (next.pathColors) next.pathColors.splice(endAnchor.segment, 1);
      if (endAnchor.segment < pathIndex) pathIndex -= 1;
      merges = 1;
      closed = isClosedSegment(merged);
    }
  }

  return { track: next, merges, closed };
}

/** Paste a whole path and merge it with any path endpoints it touches; never insert straight lines. */
export function mergePastedPath(track: Track, points: TrackPoint[], newColor?: string): PathMergeResult {
  const next = appendNewSegment(track, points, newColor);
  return mergeOverlappingPaths(next);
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

  const gaps = findPathGaps(track, 50);
  const overlaps = findPathOverlaps(track, PATH_POINT_TOLERANCE_METERS);
  return {
    pathCount: paths.length,
    orphanPointCount,
    independentPathCount,
    gapCount: gaps.length,
    maxGapMeters: gaps.length > 0 ? Math.max(...gaps.map((gap) => gap.distanceMeters)) : 0,
    overlapCount: overlaps.length,
  };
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
