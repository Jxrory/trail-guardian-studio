import L from 'leaflet';
import { DARK_MAP_BACKGROUND, POI_META } from '../domain/constants';
import type { PlanDocument, Poi, Selection, TrackPoint, VertexRef } from '../domain/types';
import { pathColorAt, pathIsVisible } from '../domain/track';
import { effectiveLayerOpacity, effectiveLayerVisible } from '../domain/document';

export interface BoxPreview {
  start: L.LatLng;
  end: L.LatLng;
}

export interface CanvasState {
  doc: PlanDocument | null;
  selection: Selection | null;
  draftPoints: TrackPoint[] | null;
  draftMode: 'click' | 'freehand' | null;
  snap: { lat: number; lng: number } | null;
  snapCandidates: Array<{ lat: number; lng: number; primary: boolean }> | null;
  lassoPoints: L.LatLng[] | null;
  box: BoxPreview | null;
  hoverVertex: VertexRef | null;
  insertPreview: { lat: number; lng: number } | null;
  connectStart: { lat: number; lng: number } | null;
  connectPreview: { from: { lat: number; lng: number }; to: { lat: number; lng: number }; warning: boolean } | null;
}

export type HitResult =
  | { kind: 'vertex'; layerId: string; vertex: VertexRef }
  | { kind: 'poi'; layerId: string; poi: Poi }
  | { kind: 'track'; layerId: string; segment: number; index: number; fraction: number; distance: number };

const EMPTY_STATE: CanvasState = {
  doc: null,
  selection: null,
  draftPoints: null,
  draftMode: null,
  snap: null,
  snapCandidates: null,
  lassoPoints: null,
  box: null,
  hoverVertex: null,
  insertPreview: null,
  connectStart: null,
  connectPreview: null,
};

function screenDistance(a: L.Point, b: L.Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export class TrackCanvasLayer extends L.Layer {
  private canvas: HTMLCanvasElement | null = null;
  private context: CanvasRenderingContext2D | null = null;
  private state: CanvasState = EMPTY_STATE;
  private frame: number | null = null;
  private map: L.Map | null = null;

  onAdd(map: L.Map): this {
    this.map = map;
    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.inset = '0';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '450';
    map.getContainer().appendChild(canvas);
    this.canvas = canvas;
    this.context = canvas.getContext('2d');
    map.on('move zoom resize viewreset', this.scheduleRedraw, this);
    this.scheduleRedraw();
    return this;
  }

  onRemove(map: L.Map): this {
    map.off('move zoom resize viewreset', this.scheduleRedraw, this);
    this.canvas?.remove();
    this.canvas = null;
    this.context = null;
    this.map = null;
    return this;
  }

  setState(next: Partial<CanvasState>): void {
    this.state = { ...this.state, ...next };
    this.scheduleRedraw();
  }

  getState(): CanvasState {
    return this.state;
  }

  private scheduleRedraw(): void {
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.redraw();
    });
  }

  private redraw(): void {
    const map = this.map;
    const canvas = this.canvas;
    const context = this.context;
    if (!map || !canvas || !context) return;
    const size = map.getSize();
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(size.x * dpr) || canvas.height !== Math.round(size.y * dpr)) {
      canvas.width = Math.round(size.x * dpr);
      canvas.height = Math.round(size.y * dpr);
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
    }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, size.x, size.y);

    const state = this.state;
    if (!state.doc) return;
    const zoom = map.getZoom();

    const layers = [...state.doc.layers]
      .reverse()
      .filter((layer) => effectiveLayerVisible(state.doc!, layer));
    for (const layer of layers) {
      context.globalAlpha = effectiveLayerOpacity(state.doc!, layer);
      layer.track.segments.forEach((segment, segmentIndex) => {
        if (!pathIsVisible(layer.track, segmentIndex)) return;
        const color = pathColorAt(layer.track, segmentIndex, layer.color);
        this.drawSegment(context, map, segment, color, 3);
        this.drawEndpoints(context, map, segment, color);
      });
      for (const poi of layer.pois) this.drawPoi(context, map, poi);
      context.globalAlpha = 1;
    }

    if (state.selection) {
      const selectedLayer = state.doc.layers.find((layer) => layer.id === state.selection?.layerId);
      if (selectedLayer && effectiveLayerVisible(state.doc, selectedLayer)) {
        const visibleSelection = {
          ...state.selection,
          vertices: state.selection.vertices.filter((vertex) =>
            pathIsVisible(selectedLayer.track, vertex.segment),
          ),
        };
        this.drawSelection(context, map, visibleSelection, selectedLayer.track.segments);
        for (const vertex of visibleSelection.vertices) {
          const point = selectedLayer.track.segments[vertex.segment]?.[vertex.index];
          if (point) this.drawVertex(context, map, point, '#F8FAFC', 4, 2);
        }
      }
    }

    const active = state.doc.layers.find((layer) => layer.id === state.doc?.activeLayerId);
    const activePointCount = active
      ? active.track.segments.reduce((total, segment) => total + segment.length, 0)
      : 0;
    if (
      active &&
      effectiveLayerVisible(state.doc, active) &&
      zoom >= 13 &&
      (zoom >= 16 || activePointCount <= 5000)
    ) {
      active.track.segments.forEach((segment, segmentIndex) => {
        if (!pathIsVisible(active.track, segmentIndex)) return;
        for (let index = 0; index < segment.length; index += 1) {
          const isSelected = state.selection?.vertices.some(
            (vertex) => vertex.segment === segmentIndex && vertex.index === index,
          );
          if (isSelected) continue;
          const color = pathColorAt(active.track, segmentIndex, active.color);
          this.drawVertex(context, map, segment[index], color, 2.2, 1);
        }
      });
    }

    if (state.insertPreview) {
      const point = map.latLngToContainerPoint([state.insertPreview.lat, state.insertPreview.lng]);
      context.save();
      context.fillStyle = 'rgba(52,211,153,0.22)';
      context.strokeStyle = '#34D399';
      context.lineWidth = 2;
      context.setLineDash([3, 2]);
      context.beginPath();
      context.arc(point.x, point.y, 7, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      context.setLineDash([]);
      context.beginPath();
      context.moveTo(point.x - 3.5, point.y);
      context.lineTo(point.x + 3.5, point.y);
      context.moveTo(point.x, point.y - 3.5);
      context.lineTo(point.x, point.y + 3.5);
      context.stroke();
      context.restore();
    }

    if (state.draftPoints && state.draftPoints.length > 0) {
      this.drawDraft(context, map, state.draftPoints);
    }

    if (state.snap) {
      const point = map.latLngToContainerPoint([state.snap.lat, state.snap.lng]);
      context.save();
      context.strokeStyle = '#34D399';
      context.lineWidth = 2;
      context.beginPath();
      context.arc(point.x, point.y, 9, 0, Math.PI * 2);
      context.stroke();
      context.restore();
    }

    if (state.snapCandidates) {
      for (const candidate of state.snapCandidates) {
        const point = map.latLngToContainerPoint([candidate.lat, candidate.lng]);
        context.save();
        context.strokeStyle = candidate.primary ? '#34D399' : '#94A3B8';
        context.fillStyle = candidate.primary ? 'rgba(52,211,153,0.18)' : 'rgba(148,163,184,0.12)';
        context.lineWidth = candidate.primary ? 2.5 : 1.5;
        context.beginPath();
        context.arc(point.x, point.y, candidate.primary ? 11 : 7, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        context.restore();
      }
    }

    if (state.connectStart) {
      const point = map.latLngToContainerPoint([state.connectStart.lat, state.connectStart.lng]);
      context.save();
      context.strokeStyle = '#34D399';
      context.fillStyle = 'rgba(52,211,153,0.15)';
      context.lineWidth = 2;
      context.setLineDash([4, 3]);
      context.beginPath();
      context.arc(point.x, point.y, 10, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      context.restore();
    }

    if (state.connectPreview) {
      const { from, to, warning } = state.connectPreview;
      const a = map.latLngToContainerPoint([from.lat, from.lng]);
      const b = map.latLngToContainerPoint([to.lat, to.lng]);
      context.save();
      context.strokeStyle = warning ? '#F59E0B' : '#34D399';
      context.fillStyle = warning ? 'rgba(245,158,11,0.15)' : 'rgba(52,211,153,0.15)';
      context.lineWidth = 2.5;
      context.setLineDash([8, 5]);
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.stroke();
      context.setLineDash([]);
      for (const point of [a, b]) {
        context.beginPath();
        context.arc(point.x, point.y, 9, 0, Math.PI * 2);
        context.fill();
        context.stroke();
      }
      context.restore();
    }

    if (state.box) {
      const a = map.latLngToContainerPoint(state.box.start);
      const b = map.latLngToContainerPoint(state.box.end);
      context.save();
      context.fillStyle = 'rgba(16,185,129,0.12)';
      context.strokeStyle = '#34D399';
      context.lineWidth = 1.5;
      context.setLineDash([5, 4]);
      context.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      context.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      context.restore();
    }

    if (state.lassoPoints && state.lassoPoints.length > 1) {
      context.save();
      context.fillStyle = 'rgba(16,185,129,0.12)';
      context.strokeStyle = '#34D399';
      context.lineWidth = 1.5;
      context.setLineDash([5, 4]);
      context.beginPath();
      state.lassoPoints.forEach((latlng, index) => {
        const point = map.latLngToContainerPoint(latlng);
        if (index === 0) context.moveTo(point.x, point.y);
        else context.lineTo(point.x, point.y);
      });
      context.closePath();
      context.fill();
      context.stroke();
      context.restore();
    }
  }

  private drawSegment(
    context: CanvasRenderingContext2D,
    map: L.Map,
    segment: TrackPoint[],
    color: string,
    width: number,
  ): void {
    if (segment.length < 2) return;
    const points = segment.map((point) => map.latLngToContainerPoint([point.lat, point.lng]));
    context.save();
    context.lineJoin = 'round';
    context.lineCap = 'round';
    context.strokeStyle = 'rgba(2,6,23,0.72)';
    context.lineWidth = width + 2;
    this.strokePath(context, points);
    context.strokeStyle = color;
    context.lineWidth = width;
    this.strokePath(context, points);
    context.restore();
  }

  private strokePath(context: CanvasRenderingContext2D, points: L.Point[]): void {
    context.beginPath();
    let last = points[0];
    context.moveTo(last.x, last.y);
    for (let index = 1; index < points.length; index += 1) {
      const point = points[index];
      if (index < points.length - 1 && screenDistance(last, point) < 1.5) continue;
      context.lineTo(point.x, point.y);
      last = point;
    }
    const final = points[points.length - 1];
    if (last !== final) context.lineTo(final.x, final.y);
    context.stroke();
  }

  private drawEndpoints(context: CanvasRenderingContext2D, map: L.Map, segment: TrackPoint[], color: string): void {
    if (segment.length === 0) return;
    const start = map.latLngToContainerPoint([segment[0].lat, segment[0].lng]);
    const end = map.latLngToContainerPoint([segment[segment.length - 1].lat, segment[segment.length - 1].lng]);
    context.save();
    context.fillStyle = color;
    context.strokeStyle = DARK_MAP_BACKGROUND;
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(start.x, start.y, 4, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.fillRect(end.x - 3.5, end.y - 3.5, 7, 7);
    context.strokeRect(end.x - 3.5, end.y - 3.5, 7, 7);
    context.restore();
  }

  private drawPoi(context: CanvasRenderingContext2D, map: L.Map, poi: Poi): void {
    const point = map.latLngToContainerPoint([poi.lat, poi.lng]);
    const meta = POI_META[poi.type];
    context.save();
    context.fillStyle = meta.color;
    context.strokeStyle = 'rgba(2,6,23,0.85)';
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(point.x, point.y, 5.5, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.fillStyle = '#F8FAFC';
    context.beginPath();
    context.arc(point.x, point.y, 1.8, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  private drawVertex(
    context: CanvasRenderingContext2D,
    map: L.Map,
    point: TrackPoint,
    color: string,
    radius: number,
    lineWidth: number,
  ): void {
    const screen = map.latLngToContainerPoint([point.lat, point.lng]);
    context.save();
    context.fillStyle = '#0F172A';
    context.beginPath();
    context.arc(screen.x, screen.y, radius + 1, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = color;
    context.beginPath();
    context.arc(screen.x, screen.y, radius, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = '#F8FAFC';
    context.lineWidth = lineWidth;
    context.stroke();
    context.restore();
  }

  private drawSelection(
    context: CanvasRenderingContext2D,
    map: L.Map,
    selection: Selection,
    segments: TrackPoint[][],
  ): void {
    const selected = selection.vertices.filter((vertex) => segments[vertex.segment]?.[vertex.index]);
    if (selected.length === 0) return;
    const groups = new Map<number, number[]>();
    for (const vertex of selected) {
      const list = groups.get(vertex.segment) ?? [];
      list.push(vertex.index);
      groups.set(vertex.segment, list);
    }
    context.save();
    context.strokeStyle = 'rgba(52,211,153,0.9)';
    context.lineWidth = 7;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    for (const [segmentIndex, indices] of groups) {
      const segment = segments[segmentIndex];
      if (!segment) continue;
      const sorted = indices.sort((a, b) => a - b);
      for (let i = 0; i < sorted.length - 1; i += 1) {
        if (sorted[i + 1] !== sorted[i] + 1) continue;
        const a = map.latLngToContainerPoint([segment[sorted[i]].lat, segment[sorted[i]].lng]);
        const b = map.latLngToContainerPoint([segment[sorted[i + 1]].lat, segment[sorted[i + 1]].lng]);
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.stroke();
      }
    }
    context.restore();
  }

  private drawDraft(context: CanvasRenderingContext2D, map: L.Map, points: TrackPoint[]): void {
    const screen = points.map((point) => map.latLngToContainerPoint([point.lat, point.lng]));
    context.save();
    context.strokeStyle = 'rgba(2,6,23,0.7)';
    context.lineWidth = 5;
    this.strokePath(context, screen);
    context.strokeStyle = '#34D399';
    context.lineWidth = 2.5;
    context.setLineDash([7, 5]);
    this.strokePath(context, screen);
    context.setLineDash([]);
    for (const point of screen) {
      context.fillStyle = '#34D399';
      context.strokeStyle = '#F8FAFC';
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(point.x, point.y, 4, 0, Math.PI * 2);
      context.fill();
      context.stroke();
    }
    context.restore();
  }

  hitTest(latlng: L.LatLng, tolerance = 10): HitResult | null {
    const map = this.map;
    const state = this.state;
    if (!map || !state.doc) return null;
    const target = map.latLngToContainerPoint(latlng);
    const zoom = map.getZoom();

    const active = state.doc.layers.find((layer) => layer.id === state.doc?.activeLayerId);
    if (active && effectiveLayerVisible(state.doc, active) && zoom >= 13) {
      for (let segmentIndex = 0; segmentIndex < active.track.segments.length; segmentIndex += 1) {
        if (!pathIsVisible(active.track, segmentIndex)) continue;
        const segment = active.track.segments[segmentIndex];
        for (let index = 0; index < segment.length; index += 1) {
          const screen = map.latLngToContainerPoint([segment[index].lat, segment[index].lng]);
          if (screenDistance(target, screen) <= tolerance) {
            return { kind: 'vertex', layerId: active.id, vertex: { segment: segmentIndex, index } };
          }
        }
      }
    }

    for (const layer of state.doc.layers) {
      if (!effectiveLayerVisible(state.doc, layer)) continue;
      for (const poi of layer.pois) {
        const screen = map.latLngToContainerPoint([poi.lat, poi.lng]);
        if (screenDistance(target, screen) <= tolerance + 2) {
          return { kind: 'poi', layerId: layer.id, poi };
        }
      }
    }

    let best: HitResult | null = null;
    for (const layer of state.doc.layers) {
      if (!effectiveLayerVisible(state.doc, layer)) continue;
      for (let segmentIndex = 0; segmentIndex < layer.track.segments.length; segmentIndex += 1) {
        if (!pathIsVisible(layer.track, segmentIndex)) continue;
        const segment = layer.track.segments[segmentIndex];
        for (let index = 0; index < segment.length - 1; index += 1) {
          const a = segment[index];
          const b = segment[index + 1];
          const pa = map.latLngToContainerPoint([a.lat, a.lng]);
          const pb = map.latLngToContainerPoint([b.lat, b.lng]);
          const dx = pb.x - pa.x;
          const dy = pb.y - pa.y;
          const lengthSquared = dx * dx + dy * dy;
          if (lengthSquared === 0) continue;
          const t = Math.max(0, Math.min(1, ((target.x - pa.x) * dx + (target.y - pa.y) * dy) / lengthSquared));
          const projection = { x: pa.x + t * dx, y: pa.y + t * dy };
          const distance = Math.hypot(target.x - projection.x, target.y - projection.y);
          if (distance <= tolerance && (!best || (best.kind === 'track' && distance < best.distance))) {
            best = { kind: 'track', layerId: layer.id, segment: segmentIndex, index, fraction: t, distance };
          }
        }
      }
    }
    return best;
  }

  verticesInBounds(bounds: L.LatLngBounds, layerId: string): VertexRef[] {
    const map = this.map;
    const state = this.state;
    if (!map || !state.doc) return [];
    const layer = state.doc.layers.find((item) => item.id === layerId);
    if (!layer || !effectiveLayerVisible(state.doc, layer)) return [];
    const vertices: VertexRef[] = [];
    layer.track.segments.forEach((segment, segmentIndex) => {
      if (!pathIsVisible(layer.track, segmentIndex)) return;
      segment.forEach((point, index) => {
        if (bounds.contains([point.lat, point.lng])) vertices.push({ segment: segmentIndex, index });
      });
    });
    return vertices;
  }

  verticesInPolygon(points: L.LatLng[], layerId: string): VertexRef[] {
    const state = this.state;
    if (!state.doc || points.length < 3) return [];
    const layer = state.doc.layers.find((item) => item.id === layerId);
    if (!layer || !effectiveLayerVisible(state.doc, layer)) return [];
    const vertices: VertexRef[] = [];
    layer.track.segments.forEach((segment, segmentIndex) => {
      if (!pathIsVisible(layer.track, segmentIndex)) return;
      segment.forEach((point, index) => {
        if (pointInPolygon([point.lat, point.lng], points)) vertices.push({ segment: segmentIndex, index });
      });
    });
    return vertices;
  }
}

function pointInPolygon(target: [number, number], polygon: L.LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const xi = polygon[i].lng;
    const yi = polygon[i].lat;
    const xj = polygon[j].lng;
    const yj = polygon[j].lat;
    const intersect = yi > target[0] !== yj > target[0] && target[1] < ((xj - xi) * (target[0] - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function selectionContains(selection: Selection | null, vertex: VertexRef): boolean {
  return Boolean(selection?.vertices.some((item) => item.segment === vertex.segment && item.index === vertex.index));
}
