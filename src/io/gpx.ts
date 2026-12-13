import type {
  ImportedFile,
  ImportedTrack,
  Poi,
  PoiDraft,
  PoiType,
  TrackPoint,
} from '../domain/types';

export interface GpxExportInput {
  name: string;
  tracks: Array<{ name: string; segments: TrackPoint[][]; pois: Poi[] }>;
  includeWaypoints: boolean;
  includeElevation: boolean;
  includeTime: boolean;
  includeRoutes?: boolean;
}

const DEFAULT_POI_NAME = '未命名点';
const DEFAULT_TRACK_NAME = '未命名轨迹';

/**
 * Keyword table kept in sync with the legacy web project and the Android client.
 * Order matters: the first matching group wins.
 */
const POI_TYPE_KEYWORDS: Array<[PoiType, string[]]> = [
  [
    'camp',
    [
      'camp',
      'campground',
      'campsite',
      'camping',
      'tent',
      'shelter',
      'hut',
      'bivouac',
      'lodge',
      '营地',
      '露营',
      '帐篷',
      '庇护',
    ],
  ],
  [
    'water',
    [
      'water',
      'drinking',
      'spring',
      'stream',
      'river',
      'well',
      'fountain',
      'tap',
      '水源',
      '取水',
      '溪',
      '泉',
      '河',
    ],
  ],
  [
    'danger',
    [
      'danger',
      'hazard',
      'warning',
      'risk',
      'rockfall',
      'cliff',
      'avalanche',
      'danger area',
      '危险',
      '警告',
      '悬崖',
      '落石',
      '雪崩',
    ],
  ],
  [
    'view',
    [
      'view',
      'viewpoint',
      'scenic',
      'scenery',
      'overlook',
      'peak',
      'summit',
      'mountain',
      '观景',
      '风景',
      '山顶',
      '山峰',
    ],
  ],
];

/** Same sym/type mapping as the Android GPX writer. */
const GPX_POI_META: Record<PoiType, { sym: string; type: string }> = {
  camp: { sym: 'Campground', type: 'camp' },
  water: { sym: 'Drinking Water', type: 'water' },
  danger: { sym: 'Danger Area', type: 'danger' },
  view: { sym: 'Scenic Area', type: 'view' },
  marker: { sym: 'Waypoint', type: 'marker' },
};

function localNameOf(element: Element): string {
  return (element.localName || element.tagName || '').toLowerCase();
}

/** Collect descendants (and, for a Document, all elements) by case-insensitive local name. */
function elementsByLocalName(root: Document | Element, name: string): Element[] {
  const target = name.toLowerCase();
  const all = root.getElementsByTagName('*');
  const result: Element[] = [];
  for (let index = 0; index < all.length; index += 1) {
    const element = all[index];
    if (localNameOf(element) === target) result.push(element);
  }
  return result;
}

function directChild(element: Element, name: string): Element | null {
  const target = name.toLowerCase();
  const children = element.children;
  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];
    if (localNameOf(child) === target) return child;
  }
  return null;
}

function directText(element: Element, name: string): string {
  return directChild(element, name)?.textContent?.trim() ?? '';
}

function firstNonEmptyText(element: Element, names: string[]): string {
  for (const name of names) {
    const text = directText(element, name);
    if (text) return text;
  }
  return '';
}

function parseFiniteNumber(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function parseElevation(value: string): number | null {
  const parsed = parseFiniteNumber(value);
  return parsed === null ? null : Math.round(parsed);
}

function parseTime(value: string): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function inferPoiType(text: string): PoiType {
  const haystack = text.toLowerCase();
  for (const [type, keywords] of POI_TYPE_KEYWORDS) {
    if (keywords.some((keyword) => haystack.includes(keyword))) return type;
  }
  return 'marker';
}

function parseXml(text: string, label: string): Document {
  const document = new DOMParser().parseFromString(text, 'text/xml');
  const parserError =
    document.querySelector('parsererror') ??
    elementsByLocalName(document, 'parsererror')[0] ??
    null;
  if (parserError) {
    throw new Error(`${label} 文件格式不正确`);
  }
  return document;
}

interface ParsedCoordinates {
  points: TrackPoint[];
  skipped: number;
}

function parseGpxTrackPoint(node: Element): TrackPoint | null {
  const lat = parseFiniteNumber(node.getAttribute('lat'));
  const lng = parseFiniteNumber(node.getAttribute('lon') ?? node.getAttribute('lng'));
  if (lat === null || lng === null || !isValidCoordinate(lat, lng)) return null;
  return {
    lat,
    lng,
    ele: parseElevation(directText(node, 'ele')),
    time: parseTime(directText(node, 'time')),
  };
}

function parseGpxWaypoint(node: Element): PoiDraft | null {
  const lat = parseFiniteNumber(node.getAttribute('lat'));
  const lng = parseFiniteNumber(node.getAttribute('lon') ?? node.getAttribute('lng'));
  if (lat === null || lng === null || !isValidCoordinate(lat, lng)) return null;

  const name = directText(node, 'name');
  const comment = directText(node, 'cmt');
  const desc = firstNonEmptyText(node, ['desc', 'cmt', 'description']);
  const sym = directText(node, 'sym');
  const gpxType = directText(node, 'type');
  const type = inferPoiType([name, comment, desc, sym, gpxType].join(' '));

  return {
    type,
    name: name || DEFAULT_POI_NAME,
    desc,
    lat,
    lng,
    ele: parseElevation(directText(node, 'ele')),
    time: parseTime(directText(node, 'time')),
    sym: sym || null,
  };
}

function parseGpx(text: string): ImportedFile {
  const document = parseXml(text, 'GPX');
  const warnings: string[] = [];
  let skippedPoints = 0;

  const tracks: ImportedTrack[] = elementsByLocalName(document, 'trk').map((trkNode) => {
    const segments = elementsByLocalName(trkNode, 'trkseg').map((segmentNode) => {
      const points: TrackPoint[] = [];
      for (const pointNode of elementsByLocalName(segmentNode, 'trkpt')) {
        const point = parseGpxTrackPoint(pointNode);
        if (point) points.push(point);
        else skippedPoints += 1;
      }
      return points;
    });
    return {
      name: directText(trkNode, 'name') || DEFAULT_TRACK_NAME,
      segments,
      kind: 'trk',
    };
  });

  for (const routeNode of elementsByLocalName(document, 'rte')) {
    const points: TrackPoint[] = [];
    for (const pointNode of elementsByLocalName(routeNode, 'rtept')) {
      const point = parseGpxTrackPoint(pointNode);
      if (point) points.push(point);
      else skippedPoints += 1;
    }
    const name = directText(routeNode, 'name') || '未命名路线';
    if (points.length === 0) {
      warnings.push(`路线「${name}」没有有效路线点`);
      continue;
    }
    tracks.push({
      name,
      segments: [points],
      kind: 'rte',
    });
  }

  const waypoints: PoiDraft[] = [];
  for (const waypointNode of elementsByLocalName(document, 'wpt')) {
    const waypoint = parseGpxWaypoint(waypointNode);
    if (waypoint) waypoints.push(waypoint);
    else skippedPoints += 1;
  }

  return {
    fileName: '',
    tracks,
    waypoints,
    warnings,
    skippedPoints,
  };
}

function parseKmlCoordinateText(text: string): ParsedCoordinates {
  const tuples = text.trim() ? text.trim().split(/\s+/) : [];
  const points: TrackPoint[] = [];
  let skipped = 0;

  for (const tuple of tuples) {
    const parts = tuple.split(',');
    const lng = parseFiniteNumber(parts[0]);
    const lat = parseFiniteNumber(parts[1]);
    const ele = parseFiniteNumber(parts[2]);
    if (lat === null || lng === null || !isValidCoordinate(lat, lng)) {
      skipped += 1;
      continue;
    }
    points.push({
      lat,
      lng,
      ele: ele === null ? null : Math.round(ele),
      time: null,
    });
  }

  return { points, skipped };
}

function parseKmlPointCoordinates(text: string): ParsedCoordinates {
  const tuple = text.trim().split(/\s+/)[0];
  if (!tuple) return { points: [], skipped: 0 };
  const parts = tuple.split(',');
  const lng = parseFiniteNumber(parts[0]);
  const lat = parseFiniteNumber(parts[1]);
  const ele = parseFiniteNumber(parts[2]);
  if (lat === null || lng === null || !isValidCoordinate(lat, lng)) {
    return { points: [], skipped: 1 };
  }
  return {
    points: [
      {
        lat,
        lng,
        ele: ele === null ? null : Math.round(ele),
        time: null,
      },
    ],
    skipped: 0,
  };
}

function parseKml(text: string): ImportedFile {
  const document = parseXml(text, 'KML');
  const tracks: ImportedTrack[] = [];
  const waypoints: PoiDraft[] = [];
  let skippedPoints = 0;

  for (const placemark of elementsByLocalName(document, 'Placemark')) {
    const name = directText(placemark, 'name');
    const lineString = elementsByLocalName(placemark, 'LineString')[0];

    if (lineString) {
      const coordinatesNode = elementsByLocalName(lineString, 'coordinates')[0];
      const parsed = parseKmlCoordinateText(coordinatesNode?.textContent ?? '');
      skippedPoints += parsed.skipped;
      tracks.push({
        name: name || DEFAULT_TRACK_NAME,
        segments: [parsed.points],
        kind: 'kml',
      });
      continue;
    }

    const point = elementsByLocalName(placemark, 'Point')[0];
    if (point) {
      const coordinatesNode = elementsByLocalName(point, 'coordinates')[0];
      const parsed = parseKmlPointCoordinates(coordinatesNode?.textContent ?? '');
      skippedPoints += parsed.skipped;
      const parsedPoint = parsed.points[0];
      if (parsedPoint) {
        const desc = firstNonEmptyText(placemark, ['desc', 'cmt', 'description']);
        waypoints.push({
          type: inferPoiType([name, desc].join(' ')),
          name: name || DEFAULT_POI_NAME,
          desc,
          lat: parsedPoint.lat,
          lng: parsedPoint.lng,
          ele: parsedPoint.ele,
          time: null,
          sym: null,
        });
      }
    }
  }

  return {
    fileName: '',
    tracks,
    waypoints,
    warnings: [],
    skippedPoints,
  };
}

export function parseTrackFile(fileName: string, text: string): ImportedFile {
  const isKml = fileName.toLowerCase().endsWith('.kml');
  const parsed = isKml ? parseKml(text) : parseGpx(text);
  return { ...parsed, fileName };
}

function escapeXml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatCoordinate(value: number): string {
  return value.toFixed(7);
}

function isoTime(millis: number): string {
  return new Date(millis).toISOString();
}

function pointBody(ele: number | null, time: number | null, includeElevation: boolean, includeTime: boolean): string {
  const elevation = includeElevation && ele !== null && Number.isFinite(ele) ? `<ele>${Math.round(ele)}</ele>` : '';
  const timestamp = includeTime && time !== null && Number.isFinite(time) ? `<time>${isoTime(time)}</time>` : '';
  return `${elevation}${timestamp}`;
}

function createWaypoint(poi: Poi, includeElevation: boolean, includeTime: boolean): string | null {
  if (!isValidCoordinate(poi.lat, poi.lng)) return null;
  const meta = GPX_POI_META[poi.type] ?? GPX_POI_META.marker;
  const body = pointBody(poi.ele, poi.time, includeElevation, includeTime);
  const name = escapeXml(poi.name.trim() || DEFAULT_POI_NAME);
  const desc = poi.desc.trim() ? `<desc>${escapeXml(poi.desc)}</desc>` : '';
  return `  <wpt lat="${formatCoordinate(poi.lat)}" lon="${formatCoordinate(poi.lng)}">${body}<name>${name}</name>${desc}<sym>${escapeXml(meta.sym)}</sym><type>${escapeXml(meta.type)}</type></wpt>`;
}

export function serializeGpx(input: GpxExportInput): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="TrailGuardian" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata><name>${escapeXml(input.name)}</name></metadata>`,
  ];

  if (input.includeWaypoints) {
    for (const track of input.tracks) {
      for (const poi of track.pois) {
        const waypoint = createWaypoint(poi, input.includeElevation, input.includeTime);
        if (waypoint) lines.push(waypoint);
      }
    }
  }

  for (const track of input.tracks) {
    lines.push('  <trk>');
    lines.push(`    <name>${escapeXml(track.name)}</name>`);
    for (const segment of track.segments) {
      lines.push('    <trkseg>');
      for (const point of segment) {
        if (!isValidCoordinate(point.lat, point.lng)) continue;
        const body = pointBody(point.ele, point.time, input.includeElevation, input.includeTime);
        lines.push(
          `      <trkpt lat="${formatCoordinate(point.lat)}" lon="${formatCoordinate(point.lng)}">${body}</trkpt>`,
        );
      }
      lines.push('    </trkseg>');
    }
    lines.push('  </trk>');
  }

  if (input.includeRoutes) {
    for (const track of input.tracks) {
      track.segments.forEach((segment, index) => {
        const routeName =
          track.segments.length > 1 ? `${track.name} ${index + 1}` : track.name;
        lines.push('  <rte>');
        lines.push(`    <name>${escapeXml(routeName)}</name>`);
        for (const point of segment) {
          if (!isValidCoordinate(point.lat, point.lng)) continue;
          const body = pointBody(point.ele, point.time, input.includeElevation, input.includeTime);
          lines.push(
            `    <rtept lat="${formatCoordinate(point.lat)}" lon="${formatCoordinate(point.lng)}">${body}</rtept>`,
          );
        }
        lines.push('  </rte>');
      });
    }
  }

  lines.push('</gpx>');
  return lines.join('\n');
}
