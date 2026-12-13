import { newId } from '../lib/id';
import { DEFAULT_DOCUMENT_NAME, DEFAULT_VIEW, LAYER_COLORS } from './constants';
import { correctPoint, correctSegments, boundsOfSegments, boundsOfPoints, padBounds } from './geo';
import { assignPathColors, allPoints, cloneTrack, combineTrackStats, duplicateTrack, emptyTrack, ensurePathData, pathMetaAt, setPathLeg, trackStats } from './track';
import type {
  Correction,
  ExportOptions,
  ExportTrack,
  ImportedFile,
  ImportOptions,
  ItineraryLeg,
  LayerGroup,
  PathMeta,
  PlanDocument,
  TrackStats,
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
    schemaVersion: 2,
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
    track: ensurePathData(assignPathColors(input.track ?? emptyTrack(), color)),
    pois: input.pois ?? [],
    legs: [],
    origin: {
      kind: input.originKind ?? 'manual',
      fileName: input.fileName,
      importedAt: input.originKind === 'import' ? Date.now() : undefined,
      correction: input.correction ?? 'none',
    },
  };
}

function normalizeLegs(legs: ItineraryLeg[] | undefined): ItineraryLeg[] {
  if (!legs) return [];
  const seen = new Set<string>();
  const normalized: ItineraryLeg[] = [];
  for (const leg of legs) {
    if (!leg || typeof leg.id !== 'string' || !leg.id || seen.has(leg.id)) continue;
    seen.add(leg.id);
    const name = typeof leg.name === 'string' && leg.name.trim() ? leg.name.trim() : '未命名行程段';
    normalized.push({ id: leg.id, name });
  }
  const same =
    normalized.length === legs.length &&
    normalized.every(
      (leg, index) => leg.id === legs[index]?.id && leg.name === legs[index]?.name,
    );
  return same ? legs : normalized;
}

function normalizeGroups(groups: LayerGroup[] | undefined): LayerGroup[] | undefined {
  if (!groups) return undefined;
  const seen = new Set<string>();
  const normalized: LayerGroup[] = [];
  for (const group of groups) {
    if (!group || typeof group.id !== 'string' || !group.id || seen.has(group.id)) continue;
    seen.add(group.id);
    const opacity =
      typeof group.opacity === 'number' && Number.isFinite(group.opacity)
        ? Math.min(1, Math.max(0.1, group.opacity))
        : 1;
    normalized.push({
      id: group.id,
      name: typeof group.name === 'string' && group.name.trim() ? group.name.trim() : '未命名分组',
      collapsed: group.collapsed === true,
      visible: group.visible !== false,
      locked: group.locked === true,
      opacity,
    });
  }
  const same =
    normalized.length === groups.length &&
    normalized.every((group, index) => {
      const source = groups[index];
      return (
        source.id === group.id &&
        source.name === group.name &&
        source.collapsed === group.collapsed &&
        source.visible === group.visible &&
        source.locked === group.locked &&
        source.opacity === group.opacity
      );
    });
  return same ? groups : normalized;
}

/** Migrate v1 documents to the v2 model without changing coordinates or content. */
export function normalizeDocument(doc: PlanDocument): PlanDocument {
  let changed = false;
  let next = doc;

  if (doc.schemaVersion !== 2) {
    next = { ...next, schemaVersion: 2 };
    changed = true;
  }

  const groups = normalizeGroups(doc.groups);
  if (groups !== doc.groups) {
    next = { ...next, groups };
    changed = true;
  }
  const validGroupIds = new Set((groups ?? []).map((group) => group.id));

  const layers = doc.layers.map((layer) => {
    const colored = assignPathColors(layer.track, layer.color);
    const withPathData = ensurePathData(colored);
    const colorsSame =
      colored.pathColors?.length === layer.track.pathColors?.length &&
      colored.pathColors?.every((color, index) => color === layer.track.pathColors?.[index]);
    let track = withPathData;
    let layerChanged = !(colorsSame && withPathData === colored);

    const legs = normalizeLegs(layer.legs);
    if (legs !== layer.legs) layerChanged = true;
    const validLegIds = new Set((legs ?? []).map((leg) => leg.id));

    if (track.pathMeta) {
      let metaChanged = false;
      const meta: Record<string, PathMeta> = {};
      for (const [id, value] of Object.entries(track.pathMeta)) {
        if (value.legId && !validLegIds.has(value.legId)) {
          meta[id] = { ...value, legId: null };
          metaChanged = true;
        } else {
          meta[id] = value;
        }
      }
      if (metaChanged) {
        track = { ...track, pathMeta: meta };
        layerChanged = true;
      }
    }

    let groupId = layer.groupId;
    if (groupId && !validGroupIds.has(groupId)) groupId = null;
    if (groupId !== layer.groupId) layerChanged = true;

    if (!layerChanged) return layer;
    changed = true;
    return {
      ...layer,
      track,
      legs,
      groupId,
    };
  });

  if (changed) next = { ...next, layers };

  if (doc.activeLayerId && !layers.some((layer) => layer.id === doc.activeLayerId)) {
    next = { ...next, activeLayerId: null };
    changed = true;
  }

  return changed ? next : doc;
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
    track: duplicateTrack(source.track),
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
    const next = updater(layer);
    if (next !== layer) changed = true;
    return next;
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

export function layersInGroup(doc: PlanDocument, groupId: string | null): TrackLayer[] {
  if (groupId === null) return doc.layers.filter((layer) => !layer.groupId);
  return doc.layers.filter((layer) => layer.groupId === groupId);
}

export function layerGroup(doc: PlanDocument, layer: TrackLayer): LayerGroup | null {
  if (!layer.groupId || !doc.groups) return null;
  return doc.groups.find((group) => group.id === layer.groupId) ?? null;
}

export function effectiveLayerVisible(doc: PlanDocument, layer: TrackLayer): boolean {
  const group = layerGroup(doc, layer);
  return layer.visible && (group?.visible ?? true);
}

export function effectiveLayerLocked(doc: PlanDocument, layer: TrackLayer): boolean {
  const group = layerGroup(doc, layer);
  return layer.locked || (group?.locked ?? false);
}

export function effectiveLayerOpacity(doc: PlanDocument, layer: TrackLayer): number {
  const group = layerGroup(doc, layer);
  return layer.opacity * (group?.opacity ?? 1);
}

export function groupStats(doc: PlanDocument, groupId: string): TrackStats {
  return combineTrackStats(
    doc.layers.filter((layer) => layer.groupId === groupId).map((layer) => trackStats(layer.track)),
  );
}

export function documentStats(doc: PlanDocument, includeLocked = false): TrackStats {
  return combineTrackStats(
    doc.layers
      .filter((layer) => includeLocked || !effectiveLayerLocked(doc, layer))
      .map((layer) => trackStats(layer.track)),
  );
}

export function addGroup(doc: PlanDocument, name?: string): PlanDocument {
  const groups = doc.groups ?? [];
  const group: LayerGroup = {
    id: newId('group'),
    name: name?.trim() || `分组 ${groups.length + 1}`,
    collapsed: false,
    visible: true,
    locked: false,
    opacity: 1,
  };
  return touch({ ...doc, groups: [...groups, group] });
}

export function updateGroup(
  doc: PlanDocument,
  groupId: string,
  patch: Partial<Omit<LayerGroup, 'id'>>,
): PlanDocument {
  if (!doc.groups) return doc;
  const index = doc.groups.findIndex((group) => group.id === groupId);
  if (index === -1) return doc;
  const current = doc.groups[index];
  const next: LayerGroup = {
    ...current,
    ...patch,
    name: patch.name?.trim() || current.name,
  };
  if (
    next.name === current.name &&
    next.collapsed === current.collapsed &&
    next.visible === current.visible &&
    next.locked === current.locked &&
    next.opacity === current.opacity
  ) {
    return doc;
  }
  const groups = [...doc.groups];
  groups[index] = next;
  return touch({ ...doc, groups });
}

export function setGroupName(doc: PlanDocument, groupId: string, name: string): PlanDocument {
  return updateGroup(doc, groupId, { name });
}

export function setGroupCollapsed(doc: PlanDocument, groupId: string, collapsed: boolean): PlanDocument {
  return updateGroup(doc, groupId, { collapsed });
}

export function setGroupVisible(doc: PlanDocument, groupId: string, visible: boolean): PlanDocument {
  return updateGroup(doc, groupId, { visible });
}

export function setGroupLocked(doc: PlanDocument, groupId: string, locked: boolean): PlanDocument {
  return updateGroup(doc, groupId, { locked });
}

export function setGroupOpacity(doc: PlanDocument, groupId: string, opacity: number): PlanDocument {
  const clamped = Math.min(1, Math.max(0.1, opacity));
  return updateGroup(doc, groupId, { opacity: clamped });
}

export function moveLayerToGroup(
  doc: PlanDocument,
  layerId: string,
  groupId: string | null,
): PlanDocument {
  const layer = doc.layers.find((item) => item.id === layerId);
  if (!layer) return doc;
  if (groupId && !doc.groups?.some((group) => group.id === groupId)) return doc;
  const nextGroupId = groupId ?? null;
  if ((layer.groupId ?? null) === nextGroupId) return doc;
  return touch({
    ...doc,
    layers: doc.layers.map((item) => (item.id === layerId ? { ...item, groupId: nextGroupId } : item)),
  });
}

export function removeGroup(
  doc: PlanDocument,
  groupId: string,
  deleteLayers = false,
): PlanDocument {
  if (!doc.groups?.some((group) => group.id === groupId)) return doc;
  const memberIndices = doc.layers
    .map((layer, index) => (layer.groupId === groupId ? index : -1))
    .filter((index) => index >= 0);
  let layers = doc.layers;
  let activeLayerId = doc.activeLayerId;
  if (deleteLayers && memberIndices.length > 0) {
    layers = doc.layers.filter((layer) => layer.groupId !== groupId);
    if (activeLayerId && !layers.some((layer) => layer.id === activeLayerId)) {
      const firstRemoved = memberIndices[0];
      activeLayerId = layers[firstRemoved]?.id ?? layers[firstRemoved - 1]?.id ?? null;
    }
  } else {
    layers = doc.layers.map((layer) =>
      layer.groupId === groupId ? { ...layer, groupId: null } : layer,
    );
  }
  return touch({
    ...doc,
    groups: doc.groups.filter((group) => group.id !== groupId),
    layers,
    activeLayerId,
  });
}

export function layerLegs(layer: TrackLayer): ItineraryLeg[] {
  return layer.legs ?? [];
}

export function addLeg(doc: PlanDocument, layerId: string, name?: string): PlanDocument {
  return updateLayer(doc, layerId, (layer) => {
    const legs = layer.legs ?? [];
    return {
      ...layer,
      legs: [
        ...legs,
        {
          id: newId('leg'),
          name: name?.trim() || `行程段 ${legs.length + 1}`,
        },
      ],
    };
  });
}

export function setLegName(
  doc: PlanDocument,
  layerId: string,
  legId: string,
  name: string,
): PlanDocument {
  const trimmed = name.trim();
  if (!trimmed) return doc;
  return updateLayer(doc, layerId, (layer) => ({
    ...layer,
    legs: (layer.legs ?? []).map((leg) => (leg.id === legId ? { ...leg, name: trimmed } : leg)),
  }));
}

export function moveLeg(
  doc: PlanDocument,
  layerId: string,
  legId: string,
  toIndex: number,
): PlanDocument {
  return updateLayer(doc, layerId, (layer) => {
    const legs = [...(layer.legs ?? [])];
    const from = legs.findIndex((leg) => leg.id === legId);
    if (from === -1) return layer;
    const target = Math.max(0, Math.min(legs.length - 1, toIndex));
    if (target === from) return layer;
    const [moved] = legs.splice(from, 1);
    legs.splice(target, 0, moved);
    return { ...layer, legs };
  });
}

export function removeLeg(doc: PlanDocument, layerId: string, legId: string): PlanDocument {
  return updateLayer(doc, layerId, (layer) => {
    if (!(layer.legs ?? []).some((leg) => leg.id === legId)) return layer;
    let track = layer.track;
    track.segments.forEach((_, index) => {
      if (pathMetaAt(track, index)?.legId === legId) track = setPathLeg(track, index, null);
    });
    return { ...layer, legs: (layer.legs ?? []).filter((leg) => leg.id !== legId), track };
  });
}

export function assignPathToLeg(
  doc: PlanDocument,
  layerId: string,
  pathIndex: number,
  legId: string | null,
): PlanDocument {
  return updateLayer(doc, layerId, (layer) => {
    if (legId && !(layer.legs ?? []).some((leg) => leg.id === legId)) return layer;
    if (pathIndex < 0 || pathIndex >= layer.track.segments.length) return layer;
    return { ...layer, track: setPathLeg(layer.track, pathIndex, legId) };
  });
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
    const trkTracks = file.tracks.filter((track) => track.kind !== 'rte');
    const routeTracks = file.tracks.filter((track) => track.kind === 'rte');
    let poisAssigned = false;
    trkTracks.forEach((track, index) => {
      const name = track.name.trim() || `${baseName} ${index + 1}`;
      layers.push(
        makeLayer(name, track.segments, poisAssigned ? [] : poisFromFile(), index),
      );
      poisAssigned = true;
    });
    if (routeTracks.length > 0) {
      const name =
        routeTracks.length === 1 && routeTracks[0].name.trim()
          ? routeTracks[0].name.trim()
          : `${baseName} 路线`;
      layers.push(
        makeLayer(
          name,
          routeTracks.flatMap((track) => track.segments),
          poisAssigned ? [] : poisFromFile(),
          layers.length,
        ),
      );
      poisAssigned = true;
    }
    if (file.waypoints.length > 0 && options.includeWaypoints && layers.length > 1) {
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


