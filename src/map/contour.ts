import L from 'leaflet';
import { decodeTerrariumElevation } from '../domain/geo';
import { getCachedTile, putCachedTile } from './tileCache';

const TILE_SIZE = 256;
const MAX_CONTOURS_PER_TILE = 36;
const MAJOR_RELIEF_THRESHOLD = 800;
const MAJOR_CONTOUR_COLOR = '#FBBF24';
const CONTOUR_SHADOW_COLOR = 'rgba(15, 23, 42, 0.62)';
const DEFAULT_ATTRIBUTION = 'Elevation tiles &copy; Mapzen / AWS Open Data';
const NETWORK_TIMEOUT_MS = 25_000;
const MAX_TILE_ATTEMPTS = 2;
const TILE_RETRY_DELAY_MS = 800;

export const TERRARIUM_URL =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

export type ContourStatus = 'loading' | 'ready' | 'error';

interface ContourTileLayerOptions {
  opacity?: number;
  onStatusChange?: (status: ContourStatus) => void;
  attribution?: string;
}

interface Point {
  x: number;
  y: number;
}

interface LabelCandidate {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
}

type DecodedImage = ImageBitmap | HTMLImageElement;

interface ContourTileCanvas extends HTMLCanvasElement {
  _trailAbortController?: AbortController;
  _trailUnloaded?: boolean;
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
 * tile. The interval doubles until the relief fits into at most 36 bands.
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
  while (relief / effectiveInterval > MAX_CONTOURS_PER_TILE) {
    effectiveInterval *= 2;
  }

  const firstLevel = Math.ceil(Math.max(0, minHeight) / effectiveInterval) * effectiveInterval;
  const majorInterval =
    effectiveInterval * (relief > MAJOR_RELIEF_THRESHOLD ? 5 : 2);

  return { interval: effectiveInterval, firstLevel, majorInterval };
}

function interpolateEdge(
  x1: number,
  y1: number,
  v1: number,
  x2: number,
  y2: number,
  v2: number,
  level: number,
): Point {
  const difference = v2 - v1;
  const ratio = Math.abs(difference) < 1e-6 ? 0.5 : (level - v1) / difference;
  return {
    x: x1 + (x2 - x1) * ratio,
    y: y1 + (y2 - y1) * ratio,
  };
}

function contourColor(level: number, isMajor: boolean): string {
  if (isMajor) return MAJOR_CONTOUR_COLOR;
  const altitudeTone = Math.min(1, Math.max(0, level / 3200));
  const green = Math.round(248 - altitudeTone * 48);
  const blue = Math.round(235 - altitudeTone * 70);
  return `rgba(255, ${green}, ${blue}, 0.82)`;
}

function drawLabel(
  context: CanvasRenderingContext2D,
  candidate: LabelCandidate | null,
  text: string,
  zoomScale: number,
): void {
  if (!candidate) return;
  const angle = Math.atan2(candidate.y2 - candidate.y1, candidate.x2 - candidate.x1);
  const rotation = Math.abs(angle) > Math.PI / 2 ? angle + Math.PI : angle;

  context.save();
  context.translate(candidate.labelX, candidate.labelY);
  context.rotate(rotation);
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = `600 ${Math.max(1.7, 10 / zoomScale)}px ui-sans-serif, system-ui, sans-serif`;
  context.lineWidth = Math.max(0.8, 2.8 / zoomScale);
  context.strokeStyle = 'rgba(15, 23, 42, 0.9)';
  context.strokeText(text, 0, 0);
  context.fillStyle = 'rgba(255, 251, 235, 0.98)';
  context.fillText(text, 0, 0);
  context.restore();
}

function drawElevationContours(
  context: CanvasRenderingContext2D,
  imageData: ImageData,
  tileZoom: number,
  currentZoom: number,
): void {
  const pixels = imageData.data;
  const heights = new Float32Array(TILE_SIZE * TILE_SIZE);
  let minHeight = Infinity;
  let maxHeight = -Infinity;

  for (let index = 0; index < heights.length; index += 1) {
    const offset = index * 4;
    const elevation = decodeTerrariumElevation(
      pixels[offset],
      pixels[offset + 1],
      pixels[offset + 2],
    );
    heights[index] = elevation;
    if (elevation < -50) continue;
    if (elevation < minHeight) minHeight = elevation;
    if (elevation > maxHeight) maxHeight = elevation;
  }

  if (!Number.isFinite(minHeight) || !Number.isFinite(maxHeight)) return;

  const { interval, firstLevel, majorInterval } = computeContourLevels(
    minHeight,
    maxHeight,
    contourIntervalForZoom(tileZoom),
  );
  const step = tileZoom >= 14 ? 1 : 2;
  const zoomScale = Math.max(1, 2 ** Math.max(0, currentZoom - tileZoom));
  const width = Math.max(0.65, 1.3 / zoomScale);
  let tileLabel: { candidate: LabelCandidate | null; level: number } | null = null;
  let tileLabelCrossings = 0;

  for (
    let level = firstLevel, levelCount = 0;
    level <= maxHeight && levelCount < MAX_CONTOURS_PER_TILE;
    level += interval, levelCount += 1
  ) {
    const isMajor = level % majorInterval === 0;
    const path = new Path2D();
    let bestCandidate: LabelCandidate | null = null;
    let longestSegment = 0;
    let hasContourLine = false;
    let crossingCount = 0;

    for (let y = 0; y < TILE_SIZE - step; y += step) {
      for (let x = 0; x < TILE_SIZE - step; x += step) {
        const index = y * TILE_SIZE + x;
        const topLeft = heights[index];
        const topRight = heights[index + step];
        const bottomRight = heights[index + TILE_SIZE * step + step];
        const bottomLeft = heights[index + TILE_SIZE * step];

        const intersections: Point[] = [];

        if ((topLeft > level) !== (topRight > level)) {
          intersections.push(interpolateEdge(x, y, topLeft, x + step, y, topRight, level));
        }
        if ((topRight > level) !== (bottomRight > level)) {
          intersections.push(
            interpolateEdge(x + step, y, topRight, x + step, y + step, bottomRight, level),
          );
        }
        if ((bottomRight > level) !== (bottomLeft > level)) {
          intersections.push(
            interpolateEdge(x + step, y + step, bottomRight, x, y + step, bottomLeft, level),
          );
        }
        if ((bottomLeft > level) !== (topLeft > level)) {
          intersections.push(
            interpolateEdge(x, y + step, bottomLeft, x, y, topLeft, level),
          );
        }

        if (intersections.length === 2) {
          const [start, end] = intersections;
          path.moveTo(start.x, start.y);
          path.lineTo(end.x, end.y);
          hasContourLine = true;
          crossingCount += 1;

          const segmentLength = Math.hypot(end.x - start.x, end.y - start.y);
          if (isMajor && segmentLength > longestSegment) {
            longestSegment = segmentLength;
            bestCandidate = {
              x1: start.x,
              y1: start.y,
              x2: end.x,
              y2: end.y,
              labelX: (start.x + end.x) / 2,
              labelY: (start.y + end.y) / 2,
            };
          }
        } else if (intersections.length === 4) {
          const centerElevation = (topLeft + topRight + bottomRight + bottomLeft) / 4;
          const pairs: Array<[Point, Point]> =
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
            path.moveTo(start.x, start.y);
            path.lineTo(end.x, end.y);
            hasContourLine = true;
            crossingCount += 1;
          }
        }
      }
    }

    if (hasContourLine) {
      context.save();
      context.lineWidth = width + Math.max(1, 2 / zoomScale);
      context.strokeStyle = CONTOUR_SHADOW_COLOR;
      context.stroke(path);
      context.restore();

      context.save();
      context.lineWidth = isMajor ? width + 0.35 : width;
      context.strokeStyle = contourColor(level, isMajor);
      context.stroke(path);
      context.restore();

      if (isMajor && crossingCount > tileLabelCrossings) {
        tileLabelCrossings = crossingCount;
        tileLabel = { candidate: bestCandidate, level };
      }
    }
  }

  if (tileLabel) {
    drawLabel(context, tileLabel.candidate, `${tileLabel.level}m`, zoomScale);
  }
}

async function terrainTileBlob(url: string, signal: AbortSignal): Promise<Blob> {
  if (signal.aborted) throw new DOMException('Tile unloaded', 'AbortError');

  const cachedBlob = await getCachedTile(url);
  if (cachedBlob) return cachedBlob;
  if (signal.aborted) throw new DOMException('Tile unloaded', 'AbortError');

  const response = await fetch(url, {
    mode: 'cors',
    signal,
  });
  if (!response.ok) throw new Error(`Terrain tile HTTP ${response.status}`);

  const blob = await response.blob();
  void putCachedTile(url, blob);
  return blob;
}

async function decodeTerrainTile(blob: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(blob);
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Terrain tile decode failed'));
    };
    image.src = objectUrl;
  });
}

/** Leaflet layer that renders cached Terrarium tiles into contour canvases. */
export class ContourTileLayer extends L.TileLayer {
  private readonly onStatusChange?: (status: ContourStatus) => void;

  constructor(options: ContourTileLayerOptions = {}) {
    super(TERRARIUM_URL, {
      tileSize: TILE_SIZE,
      maxZoom: 18,
      maxNativeZoom: 15,
      attribution: options.attribution ?? DEFAULT_ATTRIBUTION,
      noWrap: true,
      opacity: options.opacity ?? 0.72,
      keepBuffer: 0,
      updateWhenIdle: true,
    });
    this.onStatusChange = options.onStatusChange;

    this.on('tileunload', (event: L.TileEvent) => {
      const canvas = event.tile as unknown as ContourTileCanvas;
      canvas._trailUnloaded = true;
      canvas._trailAbortController?.abort();
    });
  }

  protected override createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const canvas = document.createElement('canvas') as ContourTileCanvas;
    canvas.width = TILE_SIZE;
    canvas.height = TILE_SIZE;

    const url = this.getTileUrl(coords);
    let attempts = 0;

    const renderTile = async (): Promise<void> => {
      attempts += 1;
      this.onStatusChange?.('loading');

      const controller = new AbortController();
      canvas._trailAbortController = controller;
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, NETWORK_TIMEOUT_MS);

      try {
        const blob = await terrainTileBlob(url, controller.signal);
        if (canvas._trailUnloaded) return;
        const bitmap = await decodeTerrainTile(blob);
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) throw new Error('Terrain canvas 2D context unavailable');

        try {
          context.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
          context.drawImage(bitmap, 0, 0, TILE_SIZE, TILE_SIZE);

          const imageData = context.getImageData(0, 0, TILE_SIZE, TILE_SIZE);
          context.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
          const currentZoom = this._map ? this._map.getZoom() : coords.z;
          drawElevationContours(context, imageData, coords.z, currentZoom);
        } finally {
          if ('close' in bitmap && typeof bitmap.close === 'function') {
            bitmap.close();
          }
        }

        done(undefined, canvas);
        this.onStatusChange?.('ready');
      } catch (error: unknown) {
        if (canvas._trailUnloaded) return;
        if (timedOut && attempts < MAX_TILE_ATTEMPTS) {
          await new Promise((resolve) => setTimeout(resolve, TILE_RETRY_DELAY_MS));
          if (canvas._trailUnloaded) return;
          await renderTile();
          return;
        }
        done(error instanceof Error ? error : new Error(String(error)), canvas);
        this.onStatusChange?.('error');
      } finally {
        clearTimeout(timeout);
        if (canvas._trailAbortController === controller) {
          canvas._trailAbortController = undefined;
        }
      }
    };

    void renderTile();

    return canvas;
  }
}
