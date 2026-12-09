// @vitest-environment jsdom
import L from 'leaflet';
import { describe, expect, it } from 'vitest';
import {
  TERRARIUM_URL,
  ContourTileLayer,
  computeContourLevels,
  contourIntervalForZoom,
} from '../../src/map/contour';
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

describe('contour layer exports', () => {
  it('exposes the Terrarium endpoint', () => {
    expect(TERRARIUM_URL).toBe(
      'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
    );
  });

  it('can instantiate the contour layer', () => {
    const layer = new ContourTileLayer({ opacity: 0.72 });
    expect(layer).toBeInstanceOf(ContourTileLayer);
    expect(layer).toBeInstanceOf(L.TileLayer);
  });

  it('can instantiate the cached tile layer with cache toggled', () => {
    const layer = new CachedTileLayer('https://example.com/{z}/{x}/{y}.png', {
      useCache: false,
    });
    expect(layer).toBeInstanceOf(CachedTileLayer);
    expect(layer).toBeInstanceOf(L.TileLayer);
  });
});
