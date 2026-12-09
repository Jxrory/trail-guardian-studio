import type { RgbaImage } from '../domain/geo';
import { sampleTerrariumBilinear } from '../domain/geo';
import { getCachedTile, putCachedTile } from './tileCache';

const TILE_SIZE = 256;
const MAX_NATIVE_ZOOM = 15;
const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const tileCache = new Map<string, Promise<RgbaImage>>();

function expandUrl(z: number, x: number, y: number): string {
  return TERRARIUM_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
}

async function loadTile(url: string): Promise<RgbaImage> {
  const cached = tileCache.get(url);
  if (cached) return cached;
  const promise = (async () => {
    let blob = await getCachedTile(url);
    if (!blob) {
      const response = await fetch(url, { mode: 'cors', signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`Terrarium tile ${response.status}`);
      blob = await response.blob();
      void putCachedTile(url, blob);
    }
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('无法创建画布上下文');
    context.drawImage(bitmap, 0, 0);
    if (typeof bitmap.close === 'function') bitmap.close();
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    return { data: imageData.data, width: imageData.width, height: imageData.height };
  })().catch((error) => {
    tileCache.delete(url);
    throw error;
  });
  tileCache.set(url, promise);
  return promise;
}

export async function sampleElevation(lat: number, lng: number, zoom = MAX_NATIVE_ZOOM): Promise<number | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const z = Math.min(MAX_NATIVE_ZOOM, Math.max(1, Math.floor(zoom)));
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const tileX = Math.floor(x);
  const tileY = Math.floor(y);
  if (tileX < 0 || tileY < 0 || tileX >= n || tileY >= n) return null;
  try {
    const image = await loadTile(expandUrl(z, tileX, tileY));
    const pixelX = (x - tileX) * TILE_SIZE;
    const pixelY = (y - tileY) * TILE_SIZE;
    const elevation = sampleTerrariumBilinear(image, pixelX, pixelY);
    if (elevation === null || elevation < -1000) return null;
    return Math.round(elevation);
  } catch {
    return null;
  }
}
