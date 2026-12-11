import { decodeTerrariumElevation } from '../domain/geo';

export const MAX_CONTOURS_PER_VIEW = 36;
const MAJOR_RELIEF_THRESHOLD = 800;
const MIN_SCREEN_SPACING_PX = 8;
const REFINE_SCREEN_SPACING_PX = 14;
const GRADIENT_PERCENTILE = 0.95;

export interface ContourPath {
  level: number;
  isMajor: boolean;
  /** Flat screen-space segments: x1, y1, x2, y2, ... */
  segments: number[];
}

export interface ContourPlan {
  interval: number;
  firstLevel: number;
  majorInterval: number;
  minHeight: number;
  maxHeight: number;
  levelCount: number;
  p95Gradient: number;
}

/** Choose the contour interval shown by the layer at a given map zoom. */
export function contourIntervalForZoom(zoom: number): number {
  if (zoom >= 14) return 50;
  if (zoom >= 12) return 100;
  if (zoom >= 10) return 200;
  return 500;
}

/**
 * Pick the effective interval, first contour and major-contour interval for a
 * viewport. The interval doubles until the relief fits into at most 36 bands.
 */
export function computeContourLevels(
  minHeight: number,
  maxHeight: number,
  interval: number,
): { interval: number; firstLevel: number; majorInterval: number } {
  if (!Number.isFinite(interval) || interval <= 0) {
    throw new RangeError('Contour interval must be a positive finite number');
  }
  if (!Number.isFinite(minHeight) || !Number.isFinite(maxHeight)) {
    throw new RangeError('Contour heights must be finite numbers');
  }

  const relief = maxHeight - minHeight;
  let effectiveInterval = interval;
  while (relief / effectiveInterval > MAX_CONTOURS_PER_VIEW) {
    effectiveInterval *= 2;
  }

  const firstLevel = Math.ceil(Math.max(0, minHeight) / effectiveInterval) * effectiveInterval;
  const majorInterval =
    effectiveInterval * (relief > MAJOR_RELIEF_THRESHOLD ? 5 : 2);

  return { interval: effectiveInterval, firstLevel, majorInterval };
}

/** Build a meter-valued height field from an RGBA Terrarium image. */
export function buildHeightField(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): Float32Array {
  const heights = new Float32Array(width * height);
  for (let index = 0; index < heights.length; index += 1) {
    const offset = index * 4;
    if (data[offset + 3] < 1) {
      heights[index] = Number.NaN;
      continue;
    }
    const elevation = decodeTerrariumElevation(
      data[offset],
      data[offset + 1],
      data[offset + 2],
    );
    heights[index] = elevation < -1000 ? Number.NaN : elevation;
  }
  return heights;
}

/** Bilinear sample of a height field. Returns NaN outside valid data. */
export function sampleHeightFieldBilinear(
  heights: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Number.NaN;
  if (x < 0 || y < 0 || x > width - 1 || y > height - 1) return Number.NaN;

  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;

  const topLeft = heights[y0 * width + x0];
  const topRight = heights[y0 * width + x1];
  const bottomLeft = heights[y1 * width + x0];
  const bottomRight = heights[y1 * width + x1];
  if (
    !Number.isFinite(topLeft) ||
    !Number.isFinite(topRight) ||
    !Number.isFinite(bottomLeft) ||
    !Number.isFinite(bottomRight)
  ) {
    return Number.NaN;
  }

  const top = topLeft * (1 - fx) + topRight * fx;
  const bottom = bottomLeft * (1 - fx) + bottomRight * fx;
  return top * (1 - fy) + bottom * fy;
}

/**
 * Sample the DEM at one value per CSS pixel. The resulting grid is already in
 * screen space, so marching squares produces screen-resolution geometry.
 */
export function buildScreenHeightGrid(
  heights: Float32Array,
  width: number,
  height: number,
  originX: number,
  originY: number,
  scale: number,
  cssWidth: number,
  cssHeight: number,
): Float32Array {
  const grid = new Float32Array(cssWidth * cssHeight);
  for (let y = 0; y < cssHeight; y += 1) {
    const demY = originY + (y + 0.5) * scale;
    for (let x = 0; x < cssWidth; x += 1) {
      const demX = originX + (x + 0.5) * scale;
      grid[y * cssWidth + x] = sampleHeightFieldBilinear(
        heights,
        width,
        height,
        demX,
        demY,
      );
    }
  }
  return grid;
}

/** Mild 4-neighbour smoothing; reduces 30m-DEM speckle without erasing ridges. */
export function smoothHeightField(
  heights: Float32Array,
  width: number,
  height: number,
  passes = 1,
): Float32Array {
  let current = heights;
  for (let pass = 0; pass < passes; pass += 1) {
    const next = new Float32Array(current.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        const value = current[index];
        if (!Number.isFinite(value)) {
          next[index] = Number.NaN;
          continue;
        }
        let weighted = value * 4;
        let weight = 4;
        for (const [nx, ny] of [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ] as const) {
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const neighbor = current[ny * width + nx];
          if (!Number.isFinite(neighbor)) continue;
          weighted += neighbor;
          weight += 1;
        }
        next[index] = weighted / weight;
      }
    }
    current = next;
  }
  return current;
}

/** 95th-percentile slope in meters per screen pixel, used for density control. */
export function computeGradientPercentile(
  heights: Float32Array,
  width: number,
  height: number,
): number {
  if (width < 2 || height < 2) return 0;
  const step = Math.max(1, Math.floor(Math.min(width, height) / 200));
  const samples: number[] = [];

  for (let y = 0; y < height - 1; y += step) {
    for (let x = 0; x < width - 1; x += step) {
      const value = heights[y * width + x];
      if (!Number.isFinite(value)) continue;
      const right = heights[y * width + x + 1];
      const down = heights[(y + 1) * width + x];
      if (!Number.isFinite(right) || !Number.isFinite(down)) continue;
      samples.push(Math.max(Math.abs(right - value), Math.abs(down - value)));
    }
  }

  if (samples.length === 0) return 0;
  samples.sort((a, b) => a - b);
  const index = Math.min(samples.length - 1, Math.floor(samples.length * GRADIENT_PERCENTILE));
  return samples[index] ?? 0;
}

/**
 * Pick an interval that keeps contours at least ~8px apart without refining
 * immediately; the wider 14px refinement threshold is the hysteresis band.
 */
export function computeDensityInterval(
  baseInterval: number,
  p95Gradient: number,
  relief: number,
  previousInterval: number | null = null,
): number {
  const base = Math.max(1, baseInterval);
  let interval = previousInterval && previousInterval > 0 ? previousInterval : base;

  while (relief / interval > MAX_CONTOURS_PER_VIEW) interval *= 2;

  if (p95Gradient > 0) {
    while (interval / p95Gradient < MIN_SCREEN_SPACING_PX) interval *= 2;
    while (
      previousInterval !== null &&
      interval > base &&
      interval / 2 >= base &&
      interval / 2 / p95Gradient >= REFINE_SCREEN_SPACING_PX
    ) {
      interval /= 2;
    }
  }

  return interval;
}

/** Pick contour levels for a screen-space height grid. */
export function planContourLevels(
  heights: Float32Array,
  width: number,
  height: number,
  baseInterval: number,
  previousInterval: number | null = null,
): ContourPlan {
  if (!Number.isFinite(baseInterval) || baseInterval <= 0) {
    throw new RangeError('Contour interval must be a positive finite number');
  }

  let minHeight = Infinity;
  let maxHeight = -Infinity;
  for (const value of heights) {
    if (!Number.isFinite(value)) continue;
    if (value < minHeight) minHeight = value;
    if (value > maxHeight) maxHeight = value;
  }

  if (!Number.isFinite(minHeight) || !Number.isFinite(maxHeight)) {
    return {
      interval: baseInterval,
      firstLevel: 0,
      majorInterval: baseInterval * 2,
      minHeight: 0,
      maxHeight: 0,
      levelCount: 0,
      p95Gradient: 0,
    };
  }

  const relief = maxHeight - minHeight;
  const p95Gradient = computeGradientPercentile(heights, width, height);
  const densityInterval = computeDensityInterval(
    baseInterval,
    p95Gradient,
    relief,
    previousInterval,
  );
  const levels = computeContourLevels(minHeight, maxHeight, densityInterval);
  const levelCount =
    maxHeight < levels.firstLevel
      ? 0
      : Math.min(
          MAX_CONTOURS_PER_VIEW,
          Math.floor((maxHeight - levels.firstLevel) / levels.interval) + 1,
        );

  return {
    interval: levels.interval,
    firstLevel: levels.firstLevel,
    majorInterval: levels.majorInterval,
    minHeight,
    maxHeight,
    levelCount,
    p95Gradient,
  };
}

function pushSegment(
  target: number[],
  start: { x: number; y: number },
  end: { x: number; y: number },
): void {
  if (Math.hypot(end.x - start.x, end.y - start.y) < 0.25) return;
  target.push(start.x, start.y, end.x, end.y);
}

function interpolateEdge(
  x1: number,
  y1: number,
  v1: number,
  x2: number,
  y2: number,
  v2: number,
  level: number,
): { x: number; y: number } {
  const difference = v2 - v1;
  const ratio = Math.abs(difference) < 1e-6 ? 0.5 : (level - v1) / difference;
  return {
    x: x1 + (x2 - x1) * ratio,
    y: y1 + (y2 - y1) * ratio,
  };
}

/** Marching squares over a screen-space grid. */
export function generateContourPaths(
  heights: Float32Array,
  width: number,
  height: number,
  plan: ContourPlan,
): ContourPath[] {
  const { interval, firstLevel, majorInterval, levelCount } = plan;
  if (levelCount <= 0 || width < 2 || height < 2) return [];

  const segmentsByLevel = new Map<number, number[]>();

  for (let y = 0; y < height - 1; y += 1) {
    for (let x = 0; x < width - 1; x += 1) {
      const index = y * width + x;
      const topLeft = heights[index];
      const topRight = heights[index + 1];
      const bottomRight = heights[index + width + 1];
      const bottomLeft = heights[index + width];
      if (
        !Number.isFinite(topLeft) ||
        !Number.isFinite(topRight) ||
        !Number.isFinite(bottomRight) ||
        !Number.isFinite(bottomLeft)
      ) {
        continue;
      }

      const cellMin = Math.min(topLeft, topRight, bottomRight, bottomLeft);
      const cellMax = Math.max(topLeft, topRight, bottomRight, bottomLeft);
      if (cellMax <= cellMin) continue;

      const firstIndex = Math.max(0, Math.ceil((cellMin - firstLevel) / interval));
      const lastIndex = Math.min(levelCount - 1, Math.floor((cellMax - firstLevel) / interval));

      for (let levelIndex = firstIndex; levelIndex <= lastIndex; levelIndex += 1) {
        const level = firstLevel + levelIndex * interval;
        const intersections: Array<{ x: number; y: number }> = [];

        if ((topLeft > level) !== (topRight > level)) {
          intersections.push(interpolateEdge(x, y, topLeft, x + 1, y, topRight, level));
        }
        if ((topRight > level) !== (bottomRight > level)) {
          intersections.push(
            interpolateEdge(x + 1, y, topRight, x + 1, y + 1, bottomRight, level),
          );
        }
        if ((bottomRight > level) !== (bottomLeft > level)) {
          intersections.push(
            interpolateEdge(x + 1, y + 1, bottomRight, x, y + 1, bottomLeft, level),
          );
        }
        if ((bottomLeft > level) !== (topLeft > level)) {
          intersections.push(interpolateEdge(x, y + 1, bottomLeft, x, y, topLeft, level));
        }

        if (intersections.length !== 2 && intersections.length !== 4) continue;
        const target = segmentsByLevel.get(level) ?? [];

        if (intersections.length === 2) {
          const [start, end] = intersections;
          pushSegment(target, start, end);
        } else {
          const centerElevation = (topLeft + topRight + bottomRight + bottomLeft) / 4;
          const pairs: Array<[{ x: number; y: number }, { x: number; y: number }]> =
            centerElevation > level
              ? [
                  [intersections[0], intersections[1]],
                  [intersections[2], intersections[3]],
                ]
              : [
                  [intersections[0], intersections[3]],
                  [intersections[1], intersections[2]],
                ];
          for (const [start, end] of pairs) {
            pushSegment(target, start, end);
          }
        }

        segmentsByLevel.set(level, target);
      }
    }
  }

  return [...segmentsByLevel.entries()]
    .sort(([a], [b]) => a - b)
    .map(([level, segments]) => ({
      level,
      isMajor: Math.abs(level % majorInterval) < 1e-6,
      segments,
    }));
}
