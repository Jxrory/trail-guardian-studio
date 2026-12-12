import type { Bounds, Correction, TrackPoint, TrackSegment } from './types';

const EARTH_RADIUS_METERS = 6371008.8;

export interface LatLng {
  lat: number;
  lng: number;
}

export interface RgbaImage {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}

export function distanceMeters(from: LatLng, to: LatLng): number {
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);
  const deltaLat = lat2 - lat1;
  const deltaLng = toRadians(to.lng - from.lng);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
}

export function segmentDistanceMeters(segment: TrackSegment): number {
  let total = 0;
  for (let index = 1; index < segment.length; index += 1) {
    total += distanceMeters(segment[index - 1], segment[index]);
  }
  return total;
}

export function trackDistanceMeters(segments: TrackSegment[]): number {
  return segments.reduce((total, segment) => total + segmentDistanceMeters(segment), 0);
}

export function elevationGainMeters(segments: TrackSegment[]): number {
  let gain = 0;
  for (const segment of segments) {
    for (let index = 1; index < segment.length; index += 1) {
      const previous = segment[index - 1].ele;
      const current = segment[index].ele;
      if (previous === null || current === null) continue;
      const delta = current - previous;
      if (delta >= 1) gain += delta;
    }
  }
  return gain;
}

export function elevationLossMeters(segments: TrackSegment[]): number {
  let loss = 0;
  for (const segment of segments) {
    for (let index = 1; index < segment.length; index += 1) {
      const previous = segment[index - 1].ele;
      const current = segment[index].ele;
      if (previous === null || current === null) continue;
      const delta = current - previous;
      if (delta <= -1) loss += -delta;
    }
  }
  return loss;
}

export function boundsOfPoints(points: LatLng[]): Bounds | null {
  const valid = points.filter(
    (point) => Number.isFinite(point.lat) && Number.isFinite(point.lng) && point.lat >= -90 && point.lat <= 90 && point.lng >= -180 && point.lng <= 180,
  );
  if (valid.length === 0) return null;
  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  for (const point of valid) {
    if (point.lat > north) north = point.lat;
    if (point.lat < south) south = point.lat;
    if (point.lng > east) east = point.lng;
    if (point.lng < west) west = point.lng;
  }
  return { north, south, east, west };
}

export function boundsOfSegments(segments: TrackSegment[]): Bounds | null {
  return boundsOfPoints(segments.flat());
}

export function interpolatePoint(from: TrackPoint, to: TrackPoint, fraction: number): TrackPoint {
  const t = Math.min(1, Math.max(0, fraction));
  const lerp = (a: number, b: number) => a + (b - a) * t;
  return {
    lat: lerp(from.lat, to.lat),
    lng: lerp(from.lng, to.lng),
    ele:
      from.ele !== null && to.ele !== null ? Math.round(lerp(from.ele, to.ele)) : null,
    time:
      from.time !== null && to.time !== null
        ? Math.round(lerp(from.time, to.time))
        : null,
  };
}

function project(point: TrackPoint, origin: TrackPoint): { x: number; y: number } {
  const x = toRadians(point.lng - origin.lng) * Math.cos(toRadians(origin.lat)) * EARTH_RADIUS_METERS;
  const y = toRadians(point.lat - origin.lat) * EARTH_RADIUS_METERS;
  return { x, y };
}

function perpendicularDistance(point: TrackPoint, start: TrackPoint, end: TrackPoint): number {
  const origin = start;
  const p = project(point, origin);
  const a = project(start, origin);
  const b = project(end, origin);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  const projection = { x: a.x + t * dx, y: a.y + t * dy };
  return Math.hypot(p.x - projection.x, p.y - projection.y);
}

function douglasPeucker(points: TrackPoint[], tolerance: number): TrackPoint[] {
  if (points.length <= 2) return points;
  let maxDistance = 0;
  let maxIndex = 0;
  const start = points[0];
  const end = points[points.length - 1];
  for (let index = 1; index < points.length - 1; index += 1) {
    const distance = perpendicularDistance(points[index], start, end);
    if (distance > maxDistance) {
      maxDistance = distance;
      maxIndex = index;
    }
  }
  if (maxDistance <= tolerance) return [start, end];
  const left = douglasPeucker(points.slice(0, maxIndex + 1), tolerance);
  const right = douglasPeucker(points.slice(maxIndex), tolerance);
  return [...left.slice(0, -1), ...right];
}

export function simplifySegment(points: TrackSegment, toleranceMeters: number): TrackSegment {
  if (points.length <= 2) return points;
  return douglasPeucker(points, Math.max(0, toleranceMeters));
}

const GCJ_A = 6378245.0;
const GCJ_EE = 0.00669342162296594323;

function outOfChina(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin((y / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((160.0 * Math.sin((y / 12.0) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30.0)) * 2.0) / 3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  ret += ((20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0) / 3.0;
  ret += ((20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin((x / 3.0) * Math.PI)) * 2.0) / 3.0;
  ret += ((150.0 * Math.sin((x / 12.0) * Math.PI) + 300.0 * Math.sin((x / 30.0) * Math.PI)) * 2.0) / 3.0;
  return ret;
}

export function wgs84ToGcj02(lat: number, lng: number): LatLng {
  if (outOfChina(lat, lng)) return { lat, lng };
  const dLat = transformLat(lng - 105.0, lat - 35.0);
  const dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = toRadians(lat);
  let magic = Math.sin(radLat);
  magic = 1 - GCJ_EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  const deltaLat = (dLat * 180.0) / (((GCJ_A * (1 - GCJ_EE)) / (magic * sqrtMagic)) * Math.PI);
  const deltaLng = (dLng * 180.0) / ((GCJ_A / sqrtMagic) * Math.cos(radLat) * Math.PI);
  return { lat: lat + deltaLat, lng: lng + deltaLng };
}

export function gcj02ToWgs84(lat: number, lng: number): LatLng {
  if (outOfChina(lat, lng)) return { lat, lng };
  let converted = { lat, lng };
  for (let iteration = 0; iteration < 6; iteration += 1) {
    const gcj = wgs84ToGcj02(converted.lat, converted.lng);
    converted = {
      lat: converted.lat + lat - gcj.lat,
      lng: converted.lng + lng - gcj.lng,
    };
  }
  return converted;
}

const BD_FACTOR = Math.PI * 3000.0 / 180.0;

export function bd09ToGcj02(lat: number, lng: number): LatLng {
  const x = lng;
  const y = lat;
  const z = Math.sqrt(x * x + y * y) + 0.00002 * Math.sin(y * BD_FACTOR);
  const theta = Math.atan2(y, x) + 0.000003 * Math.cos(x * BD_FACTOR);
  return {
    lat: z * Math.sin(theta) + 0.006,
    lng: z * Math.cos(theta) + 0.0065,
  };
}

export function correctPoint(point: TrackPoint, correction: Correction): TrackPoint {
  if (correction === 'none') return point;
  const converted =
    correction === 'gcj02'
      ? gcj02ToWgs84(point.lat, point.lng)
      : (() => {
          const gcj = bd09ToGcj02(point.lat, point.lng);
          return gcj02ToWgs84(gcj.lat, gcj.lng);
        })();
  return { ...point, lat: converted.lat, lng: converted.lng };
}

export function correctSegments(segments: TrackSegment[], correction: Correction): TrackSegment[] {
  if (correction === 'none') return segments;
  return segments.map((segment) => segment.map((point) => correctPoint(point, correction)));
}

export function decodeTerrariumElevation(red: number, green: number, blue: number): number {
  return red * 256 + green + blue / 256 - 32768;
}

export function sampleTerrariumBilinear(image: RgbaImage, x: number, y: number): number | null {
  const { data, width, height } = image;
  if (width <= 0 || height <= 0) return null;
  const clampedX = Math.min(width - 1, Math.max(0, x));
  const clampedY = Math.min(height - 1, Math.max(0, y));
  const x0 = Math.floor(clampedX);
  const y0 = Math.floor(clampedY);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = clampedX - x0;
  const fy = clampedY - y0;

  const elevationAt = (px: number, py: number): number => {
    const offset = (py * width + px) * 4;
    return decodeTerrariumElevation(data[offset], data[offset + 1], data[offset + 2]);
  };

  const top = elevationAt(x0, y0) * (1 - fx) + elevationAt(x1, y0) * fx;
  const bottom = elevationAt(x0, y1) * (1 - fx) + elevationAt(x1, y1) * fx;
  const value = top * (1 - fy) + bottom * fy;
  return Number.isFinite(value) ? value : null;
}

export function padBounds(bounds: Bounds, ratio = 0.15): Bounds {
  const latPad = Math.max(0.0005, (bounds.north - bounds.south) * ratio);
  const lngPad = Math.max(0.0005, (bounds.east - bounds.west) * ratio);
  return {
    north: bounds.north + latPad,
    south: bounds.south - latPad,
    east: bounds.east + lngPad,
    west: bounds.west - lngPad,
  };
}
