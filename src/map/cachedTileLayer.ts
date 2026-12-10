import L from 'leaflet';
import { getCachedTile, putCachedTile } from './tileCache';

interface CachedTileImage extends HTMLImageElement {
  _trailObjectUrl?: string;
  _trailAbortController?: AbortController;
  _trailUnloaded?: boolean;
}

const NETWORK_TIMEOUT_MS = 25_000;
const MAX_TILE_ATTEMPTS = 2;
const TILE_RETRY_DELAY_MS = 800;

function releaseObjectUrl(tile: CachedTileImage): void {
  if (!tile._trailObjectUrl) return;
  URL.revokeObjectURL(tile._trailObjectUrl);
  tile._trailObjectUrl = undefined;
}

/**
 * A Leaflet raster tile layer backed by IndexedDB.
 *
 * Cache hits are rendered from an object URL that is revoked when Leaflet
 * unloads the tile. Cache misses are fetched once, displayed from the fetched
 * blob, and written back to IndexedDB asynchronously. A failed fetch falls back
 * to the original URL and reports a Leaflet tile error.
 */
export class CachedTileLayer extends L.TileLayer {
  private readonly useCache: boolean;

  constructor(
    urlTemplate: string,
    options: L.TileLayerOptions & { useCache?: boolean } = {},
  ) {
    const { useCache = true, ...leafletOptions } = options;
    super(urlTemplate, leafletOptions);
    this.useCache = useCache;

    this.on('tileunload', (event: L.TileEvent) => {
      const tile = event.tile as CachedTileImage;
      // Abort in-flight requests for tiles that scrolled out of view or were
      // replaced by a zoom change. Without this, stale fetches keep the
      // browser's per-host connection pool busy and the new view stays blank
      // for tens of seconds on slow networks.
      tile._trailUnloaded = true;
      tile._trailAbortController?.abort();
      releaseObjectUrl(tile);
    });
  }

  protected override createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const tile = document.createElement('img') as CachedTileImage;
    tile.setAttribute('role', 'presentation');
    tile.alt = '';

    const url = this.getTileUrl(coords);
    let settled = false;

    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      releaseObjectUrl(tile);
      done(error, tile);
    };

    const succeed = (): void => {
      if (settled) return;
      settled = true;
      done(undefined, tile);
    };

    tile.addEventListener('load', succeed, { once: true });
    tile.addEventListener('error', () => fail(new Error(`Tile failed: ${url}`)), {
      once: true,
    });

    if (!this.useCache) {
      tile.src = url;
      return tile;
    }

    const showBlob = (blob: Blob): void => {
      if (tile._trailUnloaded) return;
      const objectUrl = URL.createObjectURL(blob);
      releaseObjectUrl(tile);
      tile._trailObjectUrl = objectUrl;
      tile.src = objectUrl;
    };

    let attempts = 0;

    const fetchTile = async (): Promise<void> => {
      attempts += 1;
      const controller = new AbortController();
      tile._trailAbortController = controller;
      let timedOut = false;
      const timeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, NETWORK_TIMEOUT_MS);

      try {
        const response = await fetch(url, { mode: 'cors', signal: controller.signal });
        if (!response.ok) throw new Error(`Tile HTTP ${response.status}: ${url}`);

        const blob = await response.blob();
        showBlob(blob);
        // Cache writes must not delay painting the tile.
        void putCachedTile(url, blob);
      } catch (error: unknown) {
        // A tile that was unloaded while its request was in flight no longer
        // matters; abort quietly instead of reporting a fake failure.
        if (tile._trailUnloaded) return;
        if (timedOut && attempts < MAX_TILE_ATTEMPTS) {
          await new Promise((resolve) => setTimeout(resolve, TILE_RETRY_DELAY_MS));
          if (tile._trailUnloaded) return;
          await fetchTile();
          return;
        }
        // Fall back to the direct tile URL, but still surface the failure to
        // Leaflet so the UI can show a retry / offline state.
        tile.src = url;
        fail(error instanceof Error ? error : new Error(`Tile failed: ${url}`));
      } finally {
        clearTimeout(timeout);
        if (tile._trailAbortController === controller) {
          tile._trailAbortController = undefined;
        }
      }
    };

    void (async () => {
      try {
        const cachedBlob = await getCachedTile(url);
        if (tile._trailUnloaded) return;
        if (cachedBlob) {
          showBlob(cachedBlob);
          return;
        }
      } catch {
        // A failed cache lookup should not block the network fetch.
      }
      if (tile._trailUnloaded) return;
      await fetchTile();
    })().catch((error: unknown) => {
      fail(error instanceof Error ? error : new Error(`Tile failed: ${url}`));
    });

    return tile;
  }
}
