// @vitest-environment jsdom
import L from 'leaflet';
import { describe, expect, it } from 'vitest';
import {
  TERRARIUM_URL,
  ContourCanvasLayer,
  computeContourLevels,
  contourIntervalForZoom,
} from '../../src/map/contour';
import {
  buildHeightField,
  buildScreenHeightGrid,
  computeDensityInterval,
  generateContourPaths,
  planContourLevels,
  smoothHeightField,
  type ContourPlan,
} from '../../src/map/contourGeometry';
import { CachedTileLayer } from '../../src/map/cachedTileLayer';

describe('contourIntervalForZoom', () => {
  const cases: Array<[number, number]> = [
    [18, 50],
    [14, 50],
    [13.9, 100],
    [13, 100],
    [12, 100],
    [11.9, 200],
    [11, 200],
    [10, 200],
    [9.9, 500],
    [0, 500],
    [-1, 500],
  ];

  for (const [zoom, expected] of cases) {
    it(`uses ${expected}m at zoom ${zoom}`, () => {
      expect(contourIntervalForZoom(zoom)).toBe(expected);
    });
  }
});

describe('computeContourLevels', () => {
  it('keeps the interval when the relief fits in 36 bands', () => {
    expect(computeContourLevels(0, 1800, 50)).toEqual({
      interval: 50,
      firstLevel: 0,
      majorInterval: 250,
    });
  });

  it('doubles the interval when the relief needs more than 36 bands', () => {
    expect(computeContourLevels(0, 1900, 50)).toEqual({
      interval: 100,
      firstLevel: 0,
      majorInterval: 500,
    });
  });

  it('keeps doubling until the band count fits', () => {
    expect(computeContourLevels(-1000, 6500, 50)).toEqual({
      interval: 400,
      firstLevel: 0,
      majorInterval: 2000,
    });
  });

  it('uses a 5x major interval only when relief exceeds 800m', () => {
    expect(computeContourLevels(100, 900, 50)).toEqual({
      interval: 50,
      firstLevel: 100,
      majorInterval: 100,
    });
    expect(computeContourLevels(100, 901, 50)).toEqual({
      interval: 50,
      firstLevel: 100,
      majorInterval: 250,
    });
  });

  it('starts from ceil(max(0, min)) and can start below zero input', () => {
    expect(computeContourLevels(-120, 300, 50)).toEqual({
      interval: 50,
      firstLevel: 0,
      majorInterval: 100,
    });
    expect(computeContourLevels(125, 400, 50)).toEqual({
      interval: 50,
      firstLevel: 150,
      majorInterval: 100,
    });
  });
});

describe('computeDensityInterval', () => {
  it('keeps the base interval when there is no relief or gradient pressure', () => {
    expect(computeDensityInterval(50, 0, 1800)).toBe(50);
  });

  it('coarsens when the 95th-percentile contour spacing would be under 8px', () => {
    expect(computeDensityInterval(50, 10, 1800)).toBe(100);
  });

  it('keeps a previously coarser interval until the spacing is comfortably wide', () => {
    expect(computeDensityInterval(50, 8, 1800, 100)).toBe(100);
    expect(computeDensityInterval(50, 5, 1800, 100)).toBe(100);
  });

  it('refines back toward the base interval once spacing is comfortably wide', () => {
    expect(computeDensityInterval(50, 2.5, 1800, 100)).toBe(50);
  });
});

describe('screen-space contour geometry', () => {
  it('decodes Terrarium pixels and treats transparent pixels as missing', () => {
    const data = new Uint8ClampedArray([
      128, 50, 0, 255,
      0, 0, 0, 0,
    ]);
    const heights = buildHeightField(data, 2, 1);
    expect(heights[0]).toBeCloseTo(50, 5);
    expect(Number.isNaN(heights[1])).toBe(true);
  });

  it('samples the DEM at CSS-pixel resolution with bilinear interpolation', () => {
    const heights = new Float32Array([
      0, 100,
      0, 100,
    ]);
    const grid = buildScreenHeightGrid(heights, 2, 2, -0.5, -0.5, 1, 2, 2);
    expect(Array.from(grid)).toEqual([0, 100, 0, 100]);
  });

  it('smooths isolated DEM spikes while preserving finite neighbours', () => {
    const heights = new Float32Array([
      0, 0, 0,
      0, 100, 0,
      0, 0, 0,
    ]);
    const smoothed = smoothHeightField(heights, 3, 3, 1);
    expect(smoothed[4]).toBeLessThan(100);
    expect(smoothed[4]).toBeGreaterThan(0);
    expect(smoothed[0]).toBeCloseTo(0, 5);
    expect(Number.isNaN(smoothed[4])).toBe(false);
  });

  it('plans levels using the screen-space density constraint', () => {
    const heights = new Float32Array(20 * 20);
    for (let y = 0; y < 20; y += 1) {
      for (let x = 0; x < 20; x += 1) heights[y * 20 + x] = x * 5 + 5;
    }
    const plan = planContourLevels(heights, 20, 20, 50);
    expect(plan.interval).toBe(50);
    expect(plan.firstLevel).toBe(50);
    expect(plan.levelCount).toBe(2);
  });

  it('marching squares emits screen-space segments for a ramp', () => {
    const heights = new Float32Array(20 * 20);
    for (let y = 0; y < 20; y += 1) {
      for (let x = 0; x < 20; x += 1) heights[y * 20 + x] = x * 5;
    }
    const plan: ContourPlan = {
      interval: 50,
      firstLevel: 50,
      majorInterval: 100,
      minHeight: 0,
      maxHeight: 95,
      levelCount: 1,
      p95Gradient: 5,
    };
    const paths = generateContourPaths(heights, 20, 20, plan);
    expect(paths).toHaveLength(1);
    expect(paths[0].level).toBe(50);
    expect(paths[0].isMajor).toBe(false);
    expect(paths[0].segments).toHaveLength(19 * 4);
    for (let index = 0; index < paths[0].segments.length; index += 4) {
      expect(paths[0].segments[index]).toBeCloseTo(10, 5);
      expect(paths[0].segments[index + 2]).toBeCloseTo(10, 5);
    }
  });
});

describe('contour layer exports', () => {
  it('exposes the Terrarium endpoint', () => {
    expect(TERRARIUM_URL).toBe(
      'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
    );
  });

  it('can instantiate the screen-space contour layer', () => {
    const layer = new ContourCanvasLayer({ opacity: 0.72 });
    expect(layer).toBeInstanceOf(ContourCanvasLayer);
    expect(layer).toBeInstanceOf(L.ImageOverlay);
  });

  it('can instantiate the cached tile layer with cache toggled', () => {
    const layer = new CachedTileLayer('https://example.com/{z}/{x}/{y}.png', {
      useCache: false,
    });
    expect(layer).toBeInstanceOf(L.TileLayer);
  });
});
