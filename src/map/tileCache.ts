import { getDb } from '../persistence/db';

/**
 * Read a tile blob from the local IndexedDB cache.
 *
 * Cache access is best-effort: when IndexedDB is unavailable or a read fails
 * the layer should behave as a cache miss instead of breaking the map.
 */
export async function getCachedTile(url: string): Promise<Blob | undefined> {
  try {
    const db = await getDb();
    return await db.get('tiles', url);
  } catch {
    return undefined;
  }
}

/**
 * Store a tile blob under its full URL. Writes are best-effort so a cache
 * failure never prevents the tile from being displayed.
 */
export async function putCachedTile(url: string, blob: Blob): Promise<void> {
  try {
    const db = await getDb();
    await db.put('tiles', blob, url);
  } catch {
    // Ignore quota / availability failures; the network copy remains usable.
  }
}

/** Remove every cached tile. */
export async function clearTileCache(): Promise<void> {
  try {
    const db = await getDb();
    await db.clear('tiles');
  } catch {
    // Clearing an unavailable cache is a no-op.
  }
}
