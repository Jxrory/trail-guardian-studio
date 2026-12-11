import type { Map as LeafletMap, Point } from 'leaflet';
import { getCachedTile, putCachedTile } from './tileCache';

export const TERRARIUM_URL =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const MAX_NATIVE_DEM_ZOOM = 15;

const TILE_SIZE = 256;
const NETWORK_TIMEOUT_MS = 20_000;
const MAX_TILE_ATTEMPTS = 2;
const TILE_RETRY_DELAY_MS = 800;

export interface DemMosaic {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  /** Viewport top-left in mosaic pixel coordinates. */
  originX: number;
  originY: number;
  /** DEM pixels per CSS pixel. */
  scale: number;
  demZoom: number;
  tileCount: number;
  failedTiles: number;
}

function tileUrl(z: number, x: number, y: number): string {
  return TERRARIUM_URL.replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));
}

function abortError(): DOMException {
  return new DOMException('Contour render cancelled', 'AbortError');
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(abortError());
      },
      { once: true },
    );
  });
}

async function fetchWithTimeout(url: string, signal: AbortSignal): Promise<Response> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), NETWORK_TIMEOUT_MS);
  try {
    return await fetch(url, { mode: 'cors', signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

async function loadTileBlob(url: string, signal: AbortSignal): Promise<Blob> {
  if (signal.aborted) throw abortError();
  const cached = await getCachedTile(url);
  if (cached) return cached;
  if (signal.aborted) throw abortError();

  let attempt = 0;
  let lastError: unknown = null;
  while (attempt < MAX_TILE_ATTEMPTS) {
    attempt += 1;
    try {
      const response = await fetchWithTimeout(url, signal);
      if (!response.ok) throw new Error(`Terrain tile HTTP ${response.status}`);
      const blob = await response.blob();
      void putCachedTile(url, blob);
      return blob;
    } catch (error) {
      if (signal.aborted) throw abortError();
      lastError = error;
      if (attempt < MAX_TILE_ATTEMPTS) await delay(TILE_RETRY_DELAY_MS, signal);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Terrain tile unavailable');
}

async function decodeTile(blob: Blob): Promise<ImageBitmap> {
  return createImageBitmap(blob);
}

/**
 * Load the DEM tiles covering the current viewport into one mosaic. The
 * returned origin/scale let the worker sample the mosaic at screen resolution.
 */
export async function loadDemMosaic(
  map: LeafletMap,
  size: Point,
  signal: AbortSignal,
): Promise<DemMosaic> {
  const mapZoom = map.getZoom();
  const demZoom = Math.max(0, Math.min(MAX_NATIVE_DEM_ZOOM, Math.floor(mapZoom)));
  const worldTiles = 2 ** demZoom;

  const northWest = map.containerPointToLatLng([0, 0]);
  const southEast = map.containerPointToLatLng([size.x, size.y]);
  const origin = map.project(northWest, demZoom);
  const end = map.project(southEast, demZoom);

  const margin = 1;
  const minTileX = Math.floor((origin.x - margin) / TILE_SIZE);
  const maxTileX = Math.floor((end.x + margin) / TILE_SIZE);
  const minTileY = Math.max(0, Math.floor((origin.y - margin) / TILE_SIZE));
  const maxTileY = Math.min(worldTiles - 1, Math.floor((end.y + margin) / TILE_SIZE));

  const tileColumns = Math.max(1, maxTileX - minTileX + 1);
  const tileRows = Math.max(1, maxTileY - minTileY + 1);
  const mosaicWidth = tileColumns * TILE_SIZE;
  const mosaicHeight = tileRows * TILE_SIZE;

  const canvas = document.createElement('canvas');
  canvas.width = mosaicWidth;
  canvas.height = mosaicHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('DEM mosaic canvas unavailable');

  let tileCount = 0;
  let failedTiles = 0;
  const jobs: Array<Promise<void>> = [];

  for (let tileY = minTileY; tileY <= maxTileY; tileY += 1) {
    for (let tileX = minTileX; tileX <= maxTileX; tileX += 1) {
      tileCount += 1;
      const wrappedX = ((tileX % worldTiles) + worldTiles) % worldTiles;
      const url = tileUrl(demZoom, wrappedX, tileY);
      const offsetX = (tileX - minTileX) * TILE_SIZE;
      const offsetY = (tileY - minTileY) * TILE_SIZE;

      jobs.push(
        (async () => {
          const blob = await loadTileBlob(url, signal);
          if (signal.aborted) throw abortError();
          const bitmap = await decodeTile(blob);
          try {
            context.drawImage(bitmap, offsetX, offsetY, TILE_SIZE, TILE_SIZE);
          } finally {
            bitmap.close();
          }
        })().catch((error: unknown) => {
          if (signal.aborted) throw abortError();
          failedTiles += 1;
          if (tileCount === failedTiles) throw error;
        }),
      );
    }
  }

  await Promise.all(jobs);
  if (signal.aborted) throw abortError();
  if (failedTiles === tileCount) throw new Error('All DEM tiles failed');

  const imageData = context.getImageData(0, 0, mosaicWidth, mosaicHeight);
  const scale = 2 ** (demZoom - mapZoom);

  return {
    data: imageData.data,
    width: mosaicWidth,
    height: mosaicHeight,
    originX: origin.x - minTileX * TILE_SIZE,
    originY: origin.y - minTileY * TILE_SIZE,
    scale,
    demZoom,
    tileCount,
    failedTiles,
  };
}
