import { DEFAULT_VIEW, LAYER_COLORS, POI_TYPES } from '../domain/constants';
import { normalizeDocument, sanitizeFileName } from '../domain/document';
import type { AppSettings } from '../domain/types';
import type { DocumentVersion, VersionKind } from '../persistence/versionPolicy';
import type {
  Correction,
  ItineraryLeg,
  LayerGroup,
  LayerOrigin,
  PathMeta,
  Poi,
  PlanDocument,
  Track,
  TrackLayer,
  TrackPoint,
  TrackSegment,
} from '../domain/types';
import { newId } from '../lib/id';

export const BACKUP_FORMAT = 'trail-guardian-studio-document';
export const BACKUP_VERSION = 2;

export interface DocumentBackupBundle {
  document: PlanDocument;
  versions?: DocumentVersion[];
  settings?: Partial<AppSettings>;
  appVersion?: string;
  exportedAt?: number;
}

export class DocumentBackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DocumentBackupError';
  }
}

const CORRECTIONS: Correction[] = ['none', 'gcj02', 'bd09'];
const ORIGIN_KINDS: LayerOrigin['kind'][] = ['import', 'manual', 'duplicate'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parsePoint(value: unknown, path: string): TrackPoint {
  if (!isRecord(value)) throw new DocumentBackupError(`${path} 不是有效的轨迹点`);
  const lat = optionalNumber(value.lat);
  const lng = optionalNumber(value.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new DocumentBackupError(`${path} 的经纬度无效`);
  }
  return { lat, lng, ele: optionalNumber(value.ele), time: optionalNumber(value.time) };
}

function parseTrack(value: unknown, path: string): Track {
  if (!isRecord(value) || !Array.isArray(value.segments)) {
    throw new DocumentBackupError(`${path} 缺少轨迹路径`);
  }
  const segments: TrackSegment[] = value.segments.map((segment, segmentIndex) => {
    if (!Array.isArray(segment)) {
      throw new DocumentBackupError(`${path} 第 ${segmentIndex + 1} 条路径格式无效`);
    }
    return segment.map((point, pointIndex) =>
      parsePoint(point, `${path} 第 ${segmentIndex + 1} 条路径第 ${pointIndex + 1} 点`),
    );
  });
  const colors = Array.isArray(value.pathColors)
    ? value.pathColors.filter((color): color is string => typeof color === 'string')
    : undefined;
  const pathIds = Array.isArray(value.pathIds)
    ? value.pathIds.filter((id): id is string => typeof id === 'string')
    : undefined;
  let pathMeta: Record<string, PathMeta> | undefined;
  if (isRecord(value.pathMeta)) {
    pathMeta = {};
    for (const [id, meta] of Object.entries(value.pathMeta)) {
      if (!isRecord(meta)) continue;
      pathMeta[id] = {
        name: typeof meta.name === 'string' ? meta.name : '',
        visible: meta.visible !== false,
        locked: meta.locked === true,
        legId: typeof meta.legId === 'string' && meta.legId ? meta.legId : null,
      };
    }
  }
  return {
    segments,
    ...(colors ? { pathColors: colors } : {}),
    ...(pathIds ? { pathIds } : {}),
    ...(pathMeta ? { pathMeta } : {}),
  };
}

function parseLegs(value: unknown): ItineraryLeg[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .filter(isRecord)
    .map((leg) => ({
      id: typeof leg.id === 'string' && leg.id ? leg.id : '',
      name: typeof leg.name === 'string' ? leg.name : '',
    }))
    .filter((leg) => leg.id !== '');
}

function parseGroups(value: unknown): LayerGroup[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(isRecord).map((group) => ({
    id: typeof group.id === 'string' && group.id ? group.id : newId('group'),
    name: typeof group.name === 'string' ? group.name : '',
    collapsed: group.collapsed === true,
    visible: group.visible !== false,
    locked: group.locked === true,
    opacity: optionalNumber(group.opacity) ?? 1,
  }));
}

function parsePoi(value: unknown, layerName: string): Poi {
  if (!isRecord(value)) throw new DocumentBackupError(`图层「${layerName}」中有无效的标注点`);
  const lat = optionalNumber(value.lat);
  const lng = optionalNumber(value.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new DocumentBackupError(`图层「${layerName}」中的标注点坐标无效`);
  }
  const type = POI_TYPES.includes(value.type as Poi["type"]) ? (value.type as Poi['type']) : 'marker';
  return {
    id: typeof value.id === 'string' && value.id ? value.id : newId('poi'),
    type,
    name: typeof value.name === 'string' && value.name.trim() ? value.name : '标注点',
    desc: typeof value.desc === 'string' ? value.desc : '',
    lat,
    lng,
    ele: optionalNumber(value.ele),
    time: optionalNumber(value.time),
  };
}

function parseOrigin(value: unknown): LayerOrigin {
  if (!isRecord(value)) return { kind: 'manual', correction: 'none' };
  const kind = ORIGIN_KINDS.includes(value.kind as LayerOrigin['kind'])
    ? (value.kind as LayerOrigin['kind'])
    : 'manual';
  const correction = CORRECTIONS.includes(value.correction as Correction)
    ? (value.correction as Correction)
    : 'none';
  return {
    kind,
    correction,
    fileName: typeof value.fileName === 'string' ? value.fileName : undefined,
    importedAt: optionalNumber(value.importedAt) ?? undefined,
  };
}

function parseLayer(value: unknown, index: number, usedIds: Set<string>): TrackLayer {
  if (!isRecord(value)) throw new DocumentBackupError(`第 ${index + 1} 个图层格式无效`);
  const name = typeof value.name === 'string' && value.name.trim() ? value.name : `图层 ${index + 1}`;
  const color =
    typeof value.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(value.color)
      ? value.color
      : LAYER_COLORS[index % LAYER_COLORS.length];
  const opacity = optionalNumber(value.opacity);
  const rawId = typeof value.id === 'string' && value.id ? value.id : newId('layer');
  const id = usedIds.has(rawId) ? newId('layer') : rawId;
  usedIds.add(id);
  return {
    id,
    name,
    color,
    visible: typeof value.visible === 'boolean' ? value.visible : true,
    locked: typeof value.locked === 'boolean' ? value.locked : true,
    opacity: opacity === null ? 1 : Math.min(1, Math.max(0.1, opacity)),
    track: parseTrack(value.track, `图层「${name}」`),
    pois: Array.isArray(value.pois) ? value.pois.map((poi) => parsePoi(poi, name)) : [],
    origin: parseOrigin(value.origin),
    ...(typeof value.groupId === 'string' && value.groupId
      ? { groupId: value.groupId }
      : value.groupId === null
        ? { groupId: null }
        : {}),
    ...(parseLegs(value.legs) ? { legs: parseLegs(value.legs) } : {}),
  };
}

function parseDocument(value: unknown): PlanDocument {
  if (!isRecord(value)) throw new DocumentBackupError('备份中没有规划文档');
  if (!Array.isArray(value.layers)) throw new DocumentBackupError('备份缺少图层列表');
  const layerIds = new Set<string>();
  const layers = value.layers.map((layer, index) => parseLayer(layer, index, layerIds));
  const name = typeof value.name === 'string' && value.name.trim() ? value.name : '导入的文档';
  const createdAt = optionalNumber(value.createdAt) ?? Date.now();
  const view = isRecord(value.view)
    ? {
        lat: optionalNumber(value.view.lat) ?? DEFAULT_VIEW.lat,
        lng: optionalNumber(value.view.lng) ?? DEFAULT_VIEW.lng,
        zoom: optionalNumber(value.view.zoom) ?? DEFAULT_VIEW.zoom,
      }
    : { ...DEFAULT_VIEW };
  const activeLayerId =
    typeof value.activeLayerId === 'string' && layerIds.has(value.activeLayerId)
      ? value.activeLayerId
      : null;
  return {
    id: typeof value.id === 'string' && value.id ? value.id : newId('doc'),
    name,
    createdAt,
    updatedAt: optionalNumber(value.updatedAt) ?? createdAt,
    layers,
    ...(parseGroups(value.groups) ? { groups: parseGroups(value.groups) } : {}),
    activeLayerId,
    view,
    panelCollapsed: value.panelCollapsed === true,
  };
}

function parseSettings(value: unknown): Partial<AppSettings> | undefined {
  if (!isRecord(value)) return undefined;
  const settings: Partial<AppSettings> = {};
  if (typeof value.satelliteEnabled === 'boolean') settings.satelliteEnabled = value.satelliteEnabled;
  if (typeof value.labelsEnabled === 'boolean') settings.labelsEnabled = value.labelsEnabled;
  if (typeof value.contoursEnabled === 'boolean') settings.contoursEnabled = value.contoursEnabled;
  const opacity = optionalNumber(value.contourOpacity);
  if (opacity !== null) settings.contourOpacity = Math.min(1, Math.max(0.1, opacity));
  if (isRecord(value.view)) {
    const lat = optionalNumber(value.view.lat);
    const lng = optionalNumber(value.view.lng);
    const zoom = optionalNumber(value.view.zoom);
    if (lat !== null && lng !== null && zoom !== null) settings.view = { lat, lng, zoom };
  }
  if (isRecord(value.pace)) {
    const speed = optionalNumber(value.pace.speedKmh);
    const ascent = optionalNumber(value.pace.ascentMetersPerHour);
    const rest = optionalNumber(value.pace.breakMinutes);
    if (speed !== null && ascent !== null && rest !== null) {
      settings.pace = { speedKmh: speed, ascentMetersPerHour: ascent, breakMinutes: rest };
    }
  }
  return Object.keys(settings).length > 0 ? settings : undefined;
}

function parseVersions(value: unknown): DocumentVersion[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const kinds: VersionKind[] = ['auto', 'manual', 'safety'];
  const versions = value.map((item, index) => {
    if (!isRecord(item)) throw new DocumentBackupError(`第 ${index + 1} 个历史版本格式无效`);
    if (typeof item.document !== 'object' || item.document === null) {
      throw new DocumentBackupError(`第 ${index + 1} 个历史版本缺少文档快照`);
    }
    if (typeof item.id !== 'string' || !item.id) {
      throw new DocumentBackupError(`第 ${index + 1} 个历史版本缺少 id`);
    }
    const kind = kinds.includes(item.kind as VersionKind) ? (item.kind as VersionKind) : 'auto';
    return {
      id: item.id,
      documentId: typeof item.documentId === 'string' ? item.documentId : '',
      kind,
      label: typeof item.label === 'string' ? item.label : '',
      createdAt: optionalNumber(item.createdAt) ?? Date.now(),
      document: parseDocument(item.document),
    };
  });
  return versions;
}

export function parseVersionList(value: unknown): DocumentVersion[] | undefined {
  return parseVersions(value);
}

export function parseSettingsValue(value: unknown): Partial<AppSettings> | undefined {
  return parseSettings(value);
}

/** Parse a `.tgstudio` backup bundle (also tolerates a bare PlanDocument JSON). *//** Parse a `.tgstudio` backup (also tolerates a bare PlanDocument JSON). */
export function parseDocumentBackupFile(text: string): DocumentBackupBundle {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new DocumentBackupError('文件不是有效的 JSON');
  }
  if (!isRecord(payload)) throw new DocumentBackupError('备份内容格式无效');
  if (payload.format !== undefined) {
    if (payload.format !== BACKUP_FORMAT) {
      throw new DocumentBackupError('不是野径工坊文档备份文件');
    }
    const version = optionalNumber(payload.version);
    if (version === null || version < 1) throw new DocumentBackupError('备份缺少有效的版本号');
    if (version > BACKUP_VERSION) {
      throw new DocumentBackupError(`备份版本 ${version} 高于当前支持的 ${BACKUP_VERSION}，请升级后再导入`);
    }
    return {
      document: normalizeDocument(parseDocument(payload.document)),
      versions: parseVersions(payload.versions),
      settings: parseSettings(payload.settings),
      appVersion: typeof payload.appVersion === 'string' ? payload.appVersion : undefined,
      exportedAt: optionalNumber(payload.exportedAt) ?? undefined,
    };
  }
  return { document: normalizeDocument(parseDocument(payload)) };
}

/** Backward-compatible helper that only returns the document part. */
export function parseDocumentBackup(text: string): PlanDocument {
  return parseDocumentBackupFile(text).document;
}

export function serializeDocumentBackup(
  doc: PlanDocument,
  exportedAt = Date.now(),
  extras: { versions?: DocumentVersion[]; settings?: Partial<AppSettings>; appVersion?: string } = {},
): string {
  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt,
      ...(extras.appVersion ? { appVersion: extras.appVersion } : {}),
      document: doc,
      ...(extras.versions && extras.versions.length > 0 ? { versions: extras.versions } : {}),
      ...(extras.settings ? { settings: extras.settings } : {}),
    },
    null,
    2,
  );
}

function stamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

export function backupFileName(doc: PlanDocument, date = new Date()): string {
  return `${sanitizeFileName(doc.name)}-${stamp(date)}.tgstudio`;
}
