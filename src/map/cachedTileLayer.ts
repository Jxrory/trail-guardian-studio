import L from 'leaflet';
import { getCachedTile, putCachedTile } from './tileCache';

interface CachedTileImage extends HTMLImageElement {
  _trailObjectUrl?: string;
}

const NETWORK_TIMEOUT_MS = 25_000;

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
      releaseObjectUrl(event.tile as CachedTileImage);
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
      const objectUrl = URL.createObjectURL(blob);
      releaseObjectUrl(tile);
      tile._trailObjectUrl = objectUrl;
      tile.src = objectUrl;
    };

    void getCachedTile(url)
      .then(async (cachedBlob) => {
        if (cachedBlob) {
          showBlob(cachedBlob);
          return;
        }

        const response = await fetch(url, {
          mode: 'cors',
          signal: AbortSignal.timeout(NETWORK_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`Tile HTTP ${response.status}: ${url}`);

        const blob = await response.blob();
        showBlob(blob);
        // Cache writes must not delay painting the tile.
        void putCachedTile(url, blob);
      })
      .catch((error: unknown) => {
        // Fall back to the direct tile URL, but still surface the failure to
        // Leaflet so the UI can show a retry / offline state.
        tile.src = url;
        fail(error instanceof Error ? error : new Error(`Tile failed: ${url}`));
      });

    return tile;
  }
}
