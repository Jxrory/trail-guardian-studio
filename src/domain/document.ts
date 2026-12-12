import { newId } from '../lib/id';
import { DEFAULT_DOCUMENT_NAME, DEFAULT_VIEW, LAYER_COLORS } from './constants';
import { correctPoint, correctSegments, boundsOfSegments, boundsOfPoints, padBounds } from './geo';
import { assignPathColors, cloneTrack, allPoints, emptyTrack } from './track';
import type {
  Correction,
  ExportOptions,
  ExportTrack,
  ImportedFile,
  ImportOptions,
  PlanDocument,
  Poi,
  PoiDraft,
  Track,
  TrackLayer,
} from './types';

export class LayerLockedError extends Error {
  constructor(public readonly layerId: string) {
    super('图层已锁定，解锁后才能编辑');
    this.name = 'LayerLockedError';
  }
}

export function createDocument(name?: string): PlanDocument {
  const now = Date.now();
  return {
    id: newId('doc'),
    name: name?.trim() || DEFAULT_DOCUMENT_NAME,
    createdAt: now,
    updatedAt: now,
    layers: [],
    activeLayerId: null,
    view: { ...DEFAULT_VIEW },
    panelCollapsed: false,
  };
}

export function touch(doc: PlanDocument): PlanDocument {
  return { ...doc, updatedAt: Date.now() };
}

export function getLayer(doc: PlanDocument, layerId: string | null): TrackLayer | null {
  if (!layerId) return null;
  return doc.layers.find((layer) => layer.id === layerId) ?? null;
}

export function activeLayer(doc: PlanDocument): TrackLayer | null {
  return getLayer(doc, doc.activeLayerId);
}

export function nextColor(existing: TrackLayer[]): string {
  return LAYER_COLORS[existing.length % LAYER_COLORS.length];
}

export function createLayer(input: {
  name: string;
  track?: Track;
  pois?: Poi[];
  locked?: boolean;
  color?: string;
  correction?: Correction;
  originKind?: 'import' | 'manual' | 'duplicate';
  fileName?: string;
}): TrackLayer {
  const color = input.color ?? LAYER_COLORS[0];
  return {
    id: newId('layer'),
    name: input.name.trim() || '未命名图层',
    color,
    visible: true,
    locked: input.locked ?? false,
    opacity: 1,
    track: assignPathColors(input.track ?? emptyTrack(), color),
    pois: input.pois ?? [],
    origin: {
      kind: input.originKind ?? 'manual',
      fileName: input.fileName,
      importedAt: input.originKind === 'import' ? Date.now() : undefined,
      correction: input.correction ?? 'none',
    },
  };
}

/** Backfill path colors for documents saved before per-path colors existed. */
export function normalizeDocument(doc: PlanDocument): PlanDocument {
  let changed = false;
  const layers = doc.layers.map((layer) => {
    const track = assignPathColors(layer.track, layer.color);
    if (track === layer.track) return layer;
    if (
      track.pathColors?.length === layer.track.pathColors?.length &&
      track.pathColors?.every((color, index) => color === layer.track.pathColors?.[index])
    ) {
      return layer;
    }
    changed = true;
    return { ...layer, track };
  });
  return changed ? { ...doc, layers } : doc;
}

export function addLayer(doc: PlanDocument, layer: TrackLayer, active = true): PlanDocument {
  return touch({
    ...doc,
    layers: [layer, ...doc.layers],
    activeLayerId: active ? layer.id : doc.activeLayerId,
  });
}

export function removeLayer(doc: PlanDocument, layerId: string): PlanDocument {
  const index = doc.layers.findIndex((layer) => layer.id === layerId);
  if (index === -1) return doc;
  const remaining = doc.layers.filter((layer) => layer.id !== layerId);
  let activeLayerId = doc.activeLayerId;
  if (activeLayerId === layerId) {
    activeLayerId = remaining[index]?.id ?? remaining[index - 1]?.id ?? null;
  }
  return touch({ ...doc, layers: remaining, activeLayerId });
}

export function duplicateLayer(doc: PlanDocument, layerId: string): PlanDocument {
  const index = doc.layers.findIndex((layer) => layer.id === layerId);
  if (index === -1) return doc;
  const source = doc.layers[index];
  const copy: TrackLayer = {
    ...source,
    id: newId('layer'),
    name: `${source.name} 副本`,
    locked: false,
    origin: { ...source.origin, kind: 'duplicate' },
    track: cloneTrack(source.track),
    pois: source.pois.map((poi) => ({ ...poi, id: newId('poi') })),
  };
  const layers = [...doc.layers];
  layers.splice(index, 0, copy);
  return touch({ ...doc, layers, activeLayerId: copy.id });
}

export function reorderLayer(doc: PlanDocument, layerId: string, toIndex: number): PlanDocument {
  const from = doc.layers.findIndex((layer) => layer.id === layerId);
  if (from === -1) return doc;
  const target = Math.max(0, Math.min(doc.layers.length - 1, toIndex));
  if (target === from) return doc;
  const layers = [...doc.layers];
  const [moved] = layers.splice(from, 1);
  layers.splice(target, 0, moved);
  return touch({ ...doc, layers });
}

export function updateLayer(
  doc: PlanDocument,
  layerId: string,
  updater: (layer: TrackLayer) => TrackLayer,
): PlanDocument {
  let changed = false;
  const layers = doc.layers.map((layer) => {
    if (layer.id !== layerId) return layer;
    changed = true;
    return updater(layer);
  });
  return changed ? touch({ ...doc, layers }) : doc;
}

export function setLayerName(doc: PlanDocument, layerId: string, name: string): PlanDocument {
  const trimmed = name.trim();
  if (!trimmed) return doc;
  return updateLayer(doc, layerId, (layer) => ({ ...layer, name: trimmed }));
}

export function setLayerColor(doc: PlanDocument, layerId: string, color: string): PlanDocument {
  return updateLayer(doc, layerId, (layer) => ({ ...layer, color }));
}

export function setLayerVisible(doc: PlanDocument, layerId: string, visible: boolean): PlanDocument {
  return updateLayer(doc, layerId, (layer) => ({ ...layer, visible }));
}

export function setLayerLocked(doc: PlanDocument, layerId: string, locked: boolean): PlanDocument {
  return updateLayer(doc, layerId, (layer) => ({ ...layer, locked }));
}

export function setLayerOpacity(doc: PlanDocument, layerId: string, opacity: number): PlanDocument {
  const clamped = Math.min(1, Math.max(0.1, opacity));
  return updateLayer(doc, layerId, (layer) => ({ ...layer, opacity: clamped }));
}

export function setActiveLayer(doc: PlanDocument, layerId: string | null): PlanDocument {
  if (layerId && !doc.layers.some((layer) => layer.id === layerId)) return doc;
  return { ...doc, activeLayerId: layerId };
}

function assertEditable(doc: PlanDocument, layerId: string): TrackLayer {
  const layer = getLayer(doc, layerId);
  if (!layer) throw new Error('图层不存在');
  if (layer.locked) throw new LayerLockedError(layerId);
  return layer;
}

export function updateLayerTrack(
  doc: PlanDocument,
  layerId: string,
  updater: (track: Track, layer: TrackLayer) => Track,
): PlanDocument {
  const layer = assertEditable(doc, layerId);
  return updateLayer(doc, layerId, (current) => ({ ...current, track: updater(cloneTrack(layer.track), current) }));
}

export function addPoi(doc: PlanDocument, layerId: string, draft: PoiDraft): PlanDocument {
  assertEditable(doc, layerId);
  const poi: Poi = {
    id: newId('poi'),
    type: draft.type,
    name: draft.name.trim() || '未命名点',
    desc: draft.desc.trim(),
    lat: draft.lat,
    lng: draft.lng,
    ele: draft.ele,
    time: draft.time,
  };
  return updateLayer(doc, layerId, (current) => ({ ...current, pois: [poi, ...current.pois] }));
}

export function updatePoi(doc: PlanDocument, layerId: string, poiId: string, patch: Partial<Omit<Poi, 'id'>>): PlanDocument {
  assertEditable(doc, layerId);
  return updateLayer(doc, layerId, (layer) => ({
    ...layer,
    pois: layer.pois.map((poi) => (poi.id === poiId ? { ...poi, ...patch, name: (patch.name ?? poi.name).trim() || '未命名点' } : poi)),
  }));
}

export function removePoi(doc: PlanDocument, layerId: string, poiId: string): PlanDocument {
  assertEditable(doc, layerId);
  return updateLayer(doc, layerId, (layer) => ({ ...layer, pois: layer.pois.filter((poi) => poi.id !== poiId) }));
}

export function movePoi(doc: PlanDocument, layerId: string, poiId: string, lat: number, lng: number): PlanDocument {
  assertEditable(doc, layerId);
  return updatePoi(doc, layerId, poiId, { lat, lng });
}

export function applyCorrectionToLayer(doc: PlanDocument, layerId: string, correction: Correction): PlanDocument {
  assertEditable(doc, layerId);
  return updateLayer(doc, layerId, (current) => ({
    ...current,
    track: { ...current.track, segments: correctSegments(current.track.segments, correction) },
    origin: { ...current.origin, correction },
  }));
}

export function duplicateDocument(doc: PlanDocument): PlanDocument {
  const layerIdMap = new Map<string, string>();
  const layers = doc.layers.map((layer) => {
    const layerId = newId('layer');
    layerIdMap.set(layer.id, layerId);
    return {
      ...layer,
      id: layerId,
      track: cloneTrack(layer.track),
      pois: layer.pois.map((poi) => ({ ...poi, id: newId('poi') })),
    };
  });
  return {
    ...doc,
    id: newId('doc'),
    name: `${doc.name} 副本`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    layers,
    activeLayerId: doc.activeLayerId
      ? layerIdMap.get(doc.activeLayerId) ?? layers[0]?.id ?? null
      : layers[0]?.id ?? null,
  };
}

export function layerBounds(layer: TrackLayer) {
  const trackBounds = boundsOfSegments(layer.track.segments);
  const poiBounds = boundsOfPoints(layer.pois);
  const merged = combineBounds(trackBounds, poiBounds);
  return merged ? padBounds(merged) : null;
}

export function combineBounds(a: ReturnType<typeof boundsOfSegments>, b: ReturnType<typeof boundsOfPoints>) {
  if (!a) return b;
  if (!b) return a;
  return {
    north: Math.max(a.north, b.north),
    south: Math.min(a.south, b.south),
    east: Math.max(a.east, b.east),
    west: Math.min(a.west, b.west),
  };
}

export function documentBounds(doc: PlanDocument) {
  return combineBounds(
    boundsOfSegments(doc.layers.flatMap((layer) => layer.track.segments)),
    boundsOfPoints(doc.layers.flatMap((layer) => layer.pois)),
  );
}

export function totalPoints(doc: PlanDocument): number {
  return doc.layers.reduce((total, layer) => total + allPoints(layer.track).length, 0);
}

export function layersFromImportedFile(
  file: ImportedFile,
  options: ImportOptions,
  existingColorCount: number,
): { layers: TrackLayer[]; warnings: string[] } {
  const warnings = [...file.warnings];
  const layers: TrackLayer[] = [];
  const locked = options.identity === 'reference';
  const baseName = stripExtension(file.fileName) || '导入轨迹';

  const makeLayer = (name: string, segments: Track['segments'], pois: Poi[], index: number) => {
    const corrected = correctSegments(segments, options.correction);
    return createLayer({
      name,
      track: { segments: corrected },
      pois,
      locked,
      color: LAYER_COLORS[(existingColorCount + index) % LAYER_COLORS.length],
      correction: options.correction,
      originKind: 'import',
      fileName: file.fileName,
    });
  };

  const poisFromFile = (): Poi[] => {
    if (!options.includeWaypoints) return [];
    return file.waypoints.map((draft) => {
      const corrected = correctPoint(
        { lat: draft.lat, lng: draft.lng, ele: draft.ele ?? null, time: draft.time ?? null },
        options.correction,
      );
      return {
        id: newId('poi'),
        type: draft.type,
        name: draft.name.trim() || '未命名点',
        desc: draft.desc.trim(),
        lat: corrected.lat,
        lng: corrected.lng,
        ele: draft.ele ?? null,
        time: draft.time ?? null,
      };
    });
  };

  if (file.tracks.length === 0) {
    const pois = poisFromFile();
    if (pois.length > 0) layers.push(makeLayer(baseName, [], pois, 0));
    return { layers, warnings };
  }

  if (options.splitPerTrk) {
    file.tracks.forEach((track, index) => {
      const name = track.name.trim() || `${baseName} ${index + 1}`;
      layers.push(makeLayer(name, track.segments, index === 0 ? poisFromFile() : [], index));
    });
    if (file.waypoints.length > 0 && options.includeWaypoints) {
      warnings.push('标注点已归入第一个拆分图层');
    }
  } else {
    layers.push(
      makeLayer(
        file.tracks.length === 1 && file.tracks[0].name.trim() ? file.tracks[0].name : baseName,
        file.tracks.flatMap((track) => track.segments),
        poisFromFile(),
        0,
      ),
    );
  }
  return { layers, warnings };
}

export function buildExportTracks(
  doc: PlanDocument,
  layerIds: string[],
  options: Pick<ExportOptions, 'includeWaypoints'>,
): { tracks: ExportTrack[]; warnings: string[]; pointCount: number } {
  const warnings: string[] = [];
  let pointCount = 0;
  const tracks: ExportTrack[] = [];
  for (const layerId of layerIds) {
    const layer = getLayer(doc, layerId);
    if (!layer) continue;
    const segments = layer.track.segments.filter((segment) => segment.length >= 2);
    const points = segments.reduce((total, segment) => total + segment.length, 0);
    pointCount += points;
    if (segments.length === 0) {
      if (options.includeWaypoints && layer.pois.length > 0) {
        tracks.push({ name: layer.name, segments: [], pois: layer.pois });
      } else {
        warnings.push(`图层「${layer.name}」没有可导出的轨迹`);
      }
      continue;
    }
    tracks.push({
      name: layer.name,
      segments,
      pois: options.includeWaypoints ? layer.pois : [],
    });
  }
  return { tracks, warnings, pointCount };
}

export function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return cleaned || 'trail';
}

export function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^./\\]+$/, '').trim();
}


