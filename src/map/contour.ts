import L from 'leaflet';
import {
  computeContourLevels,
  contourIntervalForZoom,
} from './contourGeometry';
import {
  MAX_NATIVE_DEM_ZOOM,
  TERRARIUM_URL,
  loadDemMosaic,
} from './contourDem';
import type { ContourWorkerRequest, ContourWorkerResponse } from './contourProtocol';
import { TERRAIN_ATTRIBUTION } from './sources';

const DEFAULT_ATTRIBUTION = TERRAIN_ATTRIBUTION;
const EMPTY_IMAGE =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
const RENDER_DEBOUNCE_MS = 80;

export type ContourStatus = 'loading' | 'ready' | 'error';

export interface ContourCanvasLayerOptions {
  opacity?: number;
  onStatusChange?: (status: ContourStatus) => void;
  attribution?: string;
}

export { MAX_NATIVE_DEM_ZOOM, TERRARIUM_URL, computeContourLevels, contourIntervalForZoom };

/**
 * Screen-space contour layer. The DEM is sampled at CSS-pixel resolution and
 * rasterised in a worker at device-pixel resolution, then placed as a Leaflet
 * image overlay. Leaflet only translates/scales the overlay during gestures;
 * it never upscales a 256px contour tile.
 */
export class ContourCanvasLayer extends L.ImageOverlay {
  private readonly onStatusChange?: (status: ContourStatus) => void;
  private readonly attribution: string;
  private map: L.Map | null = null;
  private worker: Worker | null = null;
  private abortController: AbortController | null = null;
  private renderTimer: ReturnType<typeof setTimeout> | null = null;
  private requestId = 0;
  private renderBounds: L.LatLngBounds | null = null;
  private renderZoom = 0;
  private lastZoom: number | null = null;
  private lastInterval: number | null = null;
  private imageUrl: string | null = null;
  private readyAfterLoad = false;

  constructor(options: ContourCanvasLayerOptions = {}) {
    super(EMPTY_IMAGE, L.latLngBounds([[0, 0], [0, 0]]), {
      opacity: options.opacity ?? 0.72,
      interactive: false,
      className: 'contour-overlay',
      pane: 'contourPane',
    });
    this.onStatusChange = options.onStatusChange;
    this.attribution = options.attribution ?? DEFAULT_ATTRIBUTION;
    this.on('load', this.handleImageLoad);
    this.on('error', this.handleImageError);
  }

  override onAdd(map: L.Map): this {
    if (!map.getPane('contourPane')) {
      const pane = map.createPane('contourPane');
      pane.style.zIndex = '300';
      pane.style.pointerEvents = 'none';
    }

    super.onAdd(map);
    this.map = map;
    if (!this.imageUrl) this.setUrl(EMPTY_IMAGE);
    map.attributionControl.addAttribution(this.attribution);
    map.on('moveend zoomend resize', this.scheduleRender, this);
    this.setBounds(map.getBounds());
    this.scheduleRender();
    return this;
  }

  override onRemove(map: L.Map): this {
    this.requestId += 1;
    this.abortController?.abort();
    this.abortController = null;
    if (this.renderTimer !== null) {
      clearTimeout(this.renderTimer);
      this.renderTimer = null;
    }
    this.worker?.terminate();
    this.worker = null;
    this.readyAfterLoad = false;
    map.off('moveend zoomend resize', this.scheduleRender, this);
    map.attributionControl.removeAttribution(this.attribution);
    super.onRemove(map);
    this.map = null;
    this.renderBounds = null;
    this.revokeImageUrl();
    return this;
  }

  private readonly scheduleRender = (): void => {
    if (this.renderTimer !== null) clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(() => {
      this.renderTimer = null;
      void this.render();
    }, RENDER_DEBOUNCE_MS);
  };

  private async render(): Promise<void> {
    const map = this.map;
    if (!map) return;
    const size = map.getSize();
    if (size.x <= 0 || size.y <= 0) return;

    const id = this.requestId + 1;
    this.requestId = id;
    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;
    this.onStatusChange?.('loading');

    const zoom = map.getZoom();
    const demZoom = Math.min(MAX_NATIVE_DEM_ZOOM, Math.max(0, Math.floor(zoom)));
    const previousInterval = this.lastZoom === demZoom ? this.lastInterval : null;
    const bounds = map.getBounds();
    this.renderBounds = bounds;
    this.renderZoom = zoom;

    try {
      const mosaic = await loadDemMosaic(map, size, controller.signal);
      if (id !== this.requestId || controller.signal.aborted) return;

      const worker = this.ensureWorker();
      if (!worker) throw new Error('Contour worker unavailable');

      const request: ContourWorkerRequest = {
        type: 'render',
        id,
        cssWidth: Math.round(size.x),
        cssHeight: Math.round(size.y),
        dpr: window.devicePixelRatio || 1,
        originX: mosaic.originX,
        originY: mosaic.originY,
        scale: mosaic.scale,
        demZoom: mosaic.demZoom,
        mapZoom: zoom,
        imageWidth: mosaic.width,
        imageHeight: mosaic.height,
        imageData: mosaic.data,
        baseInterval: contourIntervalForZoom(zoom),
        previousInterval,
      };
      worker.postMessage(request, [mosaic.data.buffer as ArrayBuffer]);
    } catch (error) {
      if (id !== this.requestId || controller.signal.aborted) return;
      this.onStatusChange?.('error');
    }
  }

  private ensureWorker(): Worker | null {
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined') return null;
    const worker = new Worker(new URL('./contourWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = this.handleWorkerMessage;
    worker.onerror = () => {
      if (this.map) this.onStatusChange?.('error');
    };
    this.worker = worker;
    return worker;
  }

  private readonly handleWorkerMessage = (event: MessageEvent<ContourWorkerResponse>): void => {
    const response = event.data;
    if (response.id !== this.requestId || !this.map) return;

    if (response.type === 'error') {
      this.onStatusChange?.('error');
      return;
    }

    const nextUrl = URL.createObjectURL(response.blob);
    const previousUrl = this.imageUrl;
    this.imageUrl = nextUrl;
    this.lastZoom = Math.min(MAX_NATIVE_DEM_ZOOM, Math.max(0, Math.floor(this.renderZoom)));
    this.lastInterval = response.interval;
    this.readyAfterLoad = true;

    if (this.renderBounds) this.setBounds(this.renderBounds);
    this.setUrl(nextUrl);

    if (previousUrl) {
      setTimeout(() => URL.revokeObjectURL(previousUrl), 1500);
    }
  };

  private readonly handleImageLoad = (): void => {
    if (!this.readyAfterLoad) return;
    this.readyAfterLoad = false;
    this.onStatusChange?.('ready');
  };

  private readonly handleImageError = (): void => {
    if (!this.map) return;
    this.readyAfterLoad = false;
    this.onStatusChange?.('error');
  };

  private revokeImageUrl(): void {
    if (!this.imageUrl) return;
    URL.revokeObjectURL(this.imageUrl);
    this.imageUrl = null;
  }
}
