import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type {
  DependencyStatus,
  PlanDocument,
  Selection,
  TrackPoint,
  VertexRef,
} from '../domain/types';
import { moveVertex, pointAtFraction, simplifyTrack } from '../domain/track';
import { simplifySegment } from '../domain/geo';
import { MapView } from './MapView';
import { TrackCanvasLayer, type HitResult } from './TrackCanvasLayer';

export type EditorTool = 'select' | 'draw' | 'freehand' | 'poi';
export type DrawTarget = 'new' | 'start' | 'end';

interface EditorMapProps {
  doc: PlanDocument;
  settings: {
    satelliteEnabled: boolean;
    labelsEnabled: boolean;
    contoursEnabled: boolean;
    contourOpacity: number;
    view: { lat: number; lng: number; zoom: number };
  };
  tool: EditorTool;
  drawTarget: DrawTarget;
  selection: Selection | null;
  onViewChange: (view: { lat: number; lng: number; zoom: number }) => void;
  onPointerMove: (coords: { lat: number; lng: number } | null) => void;
  onStatusChange: (status: DependencyStatus) => void;
  onSelect: (selection: Selection | null) => void;
  onDrawComplete: (points: TrackPoint[]) => void;
  onAddPoi: (lat: number, lng: number) => void;
  onEditPoi: (layerId: string, poiId: string) => void;
  onMoveVertex: (layerId: string, vertex: VertexRef, lat: number, lng: number) => void;
  onMovePoi: (layerId: string, poiId: string, lat: number, lng: number) => void;
  onInsertVertexAt: (segment: number, index: number, fraction: number) => void;
  onStatusMessage: (message: string | null) => void;
  onMapReady?: (map: L.Map) => void;
}

const SNAP_PX = 12;
const DRAG_THRESHOLD = 5;
const FREEHAND_SPACING = 8;

interface DragVertexState {
  layerId: string;
  vertex: VertexRef;
  lat: number;
  lng: number;
  startPoint: L.Point;
  started: boolean;
}

interface DragPoiState {
  layerId: string;
  poiId: string;
  lat: number;
  lng: number;
  startPoint: L.Point;
  started: boolean;
}

export function EditorMap(props: EditorMapProps) {
  const { doc, settings, tool, selection } = props;
  const [map, setMap] = useState<L.Map | null>(null);
  const [draftActive, setDraftActive] = useState(false);
  const canvasRef = useRef<TrackCanvasLayer | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const docRef = useRef(doc);
  docRef.current = doc;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const anchorRef = useRef<VertexRef | null>(null);
  const draftRef = useRef<TrackPoint[]>([]);
  const freehandRef = useRef<TrackPoint[] | null>(null);
  const dragVertexRef = useRef<DragVertexState | null>(null);
  const dragPoiRef = useRef<DragPoiState | null>(null);
  const boxRef = useRef<{ start: L.LatLng; end: L.LatLng } | null>(null);
  const lassoRef = useRef<L.LatLng[] | null>(null);
  const pressRef = useRef<{ point: L.Point; latlng: L.LatLng } | null>(null);
  const suppressClickRef = useRef(false);
  const snapRef = useRef<{ lat: number; lng: number } | null>(null);
  const spaceRef = useRef(false);

  useEffect(() => {
    if (!map) return;
    const layer = new TrackCanvasLayer();
    canvasRef.current = layer;
    layer.addTo(map);
    layer.setState({ doc: docRef.current, selection: selectionRef.current });
    map.doubleClickZoom.disable();

    const activeLayer = () => docRef.current.layers.find((item) => item.id === docRef.current.activeLayerId);

    const findSnap = (latlng: L.LatLng, zoom: number): { lat: number; lng: number } | null => {
      const target = map.latLngToContainerPoint(latlng);
      let best: { lat: number; lng: number; distance: number } | null = null;
      for (const layer of docRef.current.layers) {
        if (!layer.visible) continue;
        for (const segment of layer.track.segments) {
          const candidates: Array<{ point: TrackPoint; endpoint: boolean }> = [];
          if (segment.length > 0) {
            candidates.push({ point: segment[0], endpoint: true });
            candidates.push({ point: segment[segment.length - 1], endpoint: true });
          }
          if (zoom >= 13) for (const point of segment) candidates.push({ point, endpoint: false });
          for (const candidate of candidates) {
            const screen = map.latLngToContainerPoint([candidate.point.lat, candidate.point.lng]);
            const distance = Math.hypot(screen.x - target.x, screen.y - target.y);
            if (distance <= SNAP_PX && (!best || distance < best.distance)) {
              best = { lat: candidate.point.lat, lng: candidate.point.lng, distance };
            }
          }
        }
      }
      return best ? { lat: best.lat, lng: best.lng } : null;
    };

    const updateCursor = (latlng?: L.LatLng) => {
      const container = map.getContainer();
      if (toolRef.current === 'draw' || toolRef.current === 'freehand' || toolRef.current === 'poi') {
        container.style.cursor = 'crosshair';
        return;
      }
      if (dragVertexRef.current || dragPoiRef.current) {
        container.style.cursor = 'grabbing';
        return;
      }
      if (latlng && canvasRef.current) {
        const hit = canvasRef.current.hitTest(latlng, 8);
        if (hit?.kind === 'vertex') {
          container.style.cursor = 'pointer';
          return;
        }
        if (hit?.kind === 'poi') {
          container.style.cursor = 'pointer';
          return;
        }
      }
      container.style.cursor = '';
    };

    const setPreviewDoc = (preview: PlanDocument) => {
      layer.setState({ doc: preview });
    };

    const commitVertexDrag = () => {
      const drag = dragVertexRef.current;
      if (!drag) return;
      propsRef.current.onMoveVertex(drag.layerId, drag.vertex, drag.lat, drag.lng);
      dragVertexRef.current = null;
      map.dragging.enable();
      layer.setState({ doc: docRef.current });
    };

    const commitPoiDrag = () => {
      const drag = dragPoiRef.current;
      if (!drag) return;
      propsRef.current.onMovePoi(drag.layerId, drag.poiId, drag.lat, drag.lng);
      dragPoiRef.current = null;
      map.dragging.enable();
      layer.setState({ doc: docRef.current });
    };

    const finishDraw = () => {
      const points = draftRef.current;
      draftRef.current = [];
      setDraftActive(false);
      snapRef.current = null;
      layer.setState({ draftPoints: null, draftMode: null, snap: null });
      if (points.length < 2) {
        if (points.length === 1) propsRef.current.onStatusMessage('至少需要两个点才能生成轨迹');
        return;
      }
      propsRef.current.onDrawComplete(points.map((point) => ({ ...point })));
    };

    const cancelDraw = () => {
      draftRef.current = [];
      setDraftActive(false);
      snapRef.current = null;
      layer.setState({ draftPoints: null, draftMode: null, snap: null });
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.code === 'Space') {
        spaceRef.current = true;
        map.dragging.enable();
        map.getContainer().style.cursor = 'grab';
      }
      if (event.key === 'Enter' && draftRef.current.length > 0) {
        event.preventDefault();
        finishDraw();
      }
      if (event.key === 'Escape') {
        cancelDraw();
        boxRef.current = null;
        lassoRef.current = null;
        layer.setState({ box: null, lassoPoints: null });
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      spaceRef.current = false;
      if (!dragVertexRef.current && !dragPoiRef.current) map.dragging.enable();
      updateCursor();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const handleClick = (event: L.LeafletMouseEvent) => {
      if (suppressClickRef.current) {
        suppressClickRef.current = false;
        return;
      }
      const currentTool = toolRef.current;
      if (currentTool === 'draw') {
        const snapped = findSnap(event.latlng, map.getZoom());
        const point: TrackPoint = {
          lat: snapped?.lat ?? event.latlng.lat,
          lng: snapped?.lng ?? event.latlng.lng,
          ele: null,
          time: null,
        };
        draftRef.current = [...draftRef.current, point];
        setDraftActive(true);
        snapRef.current = null;
        layer.setState({ draftPoints: draftRef.current, draftMode: 'click', snap: null });
        return;
      }
      if (currentTool === 'poi') {
        propsRef.current.onAddPoi(event.latlng.lat, event.latlng.lng);
        return;
      }
      if (currentTool !== 'select') return;
      const hit = layer.hitTest(event.latlng, 10);
      if (hit?.kind === 'vertex') {
        const active = activeLayer();
        if (!active || active.id !== hit.layerId) {
          propsRef.current.onSelect({ layerId: hit.layerId, vertices: [hit.vertex] });
          anchorRef.current = hit.vertex;
          return;
        }
        const existing = selectionRef.current?.layerId === hit.layerId ? selectionRef.current.vertices : [];
        if (event.originalEvent.shiftKey) {
          const anchor = anchorRef.current ?? existing[0] ?? hit.vertex;
          const range = rangeVertices(anchor, hit.vertex);
          propsRef.current.onSelect({ layerId: hit.layerId, vertices: mergeVertices(existing, range) });
        } else if (event.originalEvent.ctrlKey || event.originalEvent.metaKey) {
          const toggled = toggleVertex(existing, hit.vertex);
          propsRef.current.onSelect(toggled.length > 0 ? { layerId: hit.layerId, vertices: toggled } : null);
        } else {
          propsRef.current.onSelect({ layerId: hit.layerId, vertices: [hit.vertex] });
          anchorRef.current = hit.vertex;
        }
        return;
      }
      if (!event.originalEvent.shiftKey) propsRef.current.onSelect(null);
    };

    const handleMouseDown = (event: L.LeafletMouseEvent) => {
      pressRef.current = { point: event.containerPoint, latlng: event.latlng };
      suppressClickRef.current = false;
      const currentTool = toolRef.current;
      if (currentTool === 'freehand') {
        freehandRef.current = [{ lat: event.latlng.lat, lng: event.latlng.lng, ele: null, time: null }];
        map.dragging.disable();
        layer.setState({ draftPoints: freehandRef.current, draftMode: 'freehand' });
        return;
      }
      if (currentTool !== 'select') return;
      const hit = layer.hitTest(event.latlng, 8);
      if (hit?.kind === 'vertex') {
        const active = activeLayer();
        if (active && active.id === hit.layerId && !active.locked && !event.originalEvent.shiftKey && !event.originalEvent.ctrlKey && !event.originalEvent.metaKey) {
          dragVertexRef.current = {
            layerId: hit.layerId,
            vertex: hit.vertex,
            lat: event.latlng.lat,
            lng: event.latlng.lng,
            startPoint: event.containerPoint,
            started: false,
          };
        }
        return;
      }
      if (hit?.kind === 'poi') {
        const layerOfPoi = docRef.current.layers.find((item) => item.id === hit.layerId);
        if (layerOfPoi && !layerOfPoi.locked) {
          dragPoiRef.current = {
            layerId: hit.layerId,
            poiId: hit.poi.id,
            lat: hit.poi.lat,
            lng: hit.poi.lng,
            startPoint: event.containerPoint,
            started: false,
          };
        }
        return;
      }
      if (event.originalEvent.altKey) {
        lassoRef.current = [event.latlng];
        map.dragging.disable();
        layer.setState({ lassoPoints: lassoRef.current });
        return;
      }
      if (event.originalEvent.shiftKey) {
        boxRef.current = { start: event.latlng, end: event.latlng };
        map.dragging.disable();
        layer.setState({ box: boxRef.current });
      }
    };

    const handleMouseMove = (event: L.LeafletMouseEvent) => {
      updateCursor(event.latlng);
      if (dragVertexRef.current) {
        const drag = dragVertexRef.current;
        if (!drag.started) {
          if (drag.startPoint.distanceTo(event.containerPoint) <= DRAG_THRESHOLD) return;
          drag.started = true;
          map.dragging.disable();
          suppressClickRef.current = true;
        }
        drag.lat = event.latlng.lat;
        drag.lng = event.latlng.lng;
        const preview: PlanDocument = {
          ...docRef.current,
          layers: docRef.current.layers.map((item) =>
            item.id === drag.layerId
              ? { ...item, track: moveVertex(item.track, drag.vertex, drag.lat, drag.lng) }
              : item,
          ),
        };
        setPreviewDoc(preview);
        return;
      }
      if (dragPoiRef.current) {
        const drag = dragPoiRef.current;
        if (!drag.started) {
          if (drag.startPoint.distanceTo(event.containerPoint) <= DRAG_THRESHOLD) return;
          drag.started = true;
          map.dragging.disable();
          suppressClickRef.current = true;
        }
        drag.lat = event.latlng.lat;
        drag.lng = event.latlng.lng;
        const preview: PlanDocument = {
          ...docRef.current,
          layers: docRef.current.layers.map((item) =>
            item.id === drag.layerId
              ? {
                  ...item,
                  pois: item.pois.map((poi) =>
                    poi.id === drag.poiId ? { ...poi, lat: drag.lat, lng: drag.lng } : poi,
                  ),
                }
              : item,
          ),
        };
        setPreviewDoc(preview);
        return;
      }
      if (freehandRef.current) {
        const points = freehandRef.current;
        const last = points[points.length - 1];
        const lastScreen = map.latLngToContainerPoint([last.lat, last.lng]);
        if (lastScreen.distanceTo(event.containerPoint) >= FREEHAND_SPACING) {
          points.push({ lat: event.latlng.lat, lng: event.latlng.lng, ele: null, time: null });
          layer.setState({ draftPoints: [...points] });
        }
        return;
      }
      if (boxRef.current) {
        boxRef.current.end = event.latlng;
        layer.setState({ box: { ...boxRef.current } });
        return;
      }
      if (lassoRef.current) {
        const last = lassoRef.current[lassoRef.current.length - 1];
        if (last.distanceTo(event.latlng) > 4) {
          lassoRef.current.push(event.latlng);
          layer.setState({ lassoPoints: [...lassoRef.current] });
        }
        return;
      }
      if (toolRef.current === 'draw') {
        const snap = findSnap(event.latlng, map.getZoom());
        snapRef.current = snap;
        layer.setState({ snap });
      }
    };

    const handleMouseUp = (event: L.LeafletMouseEvent) => {
      const press = pressRef.current;
      const moved = press ? press.point.distanceTo(event.containerPoint) : 0;
      if (moved > DRAG_THRESHOLD) suppressClickRef.current = true;

      if (dragVertexRef.current) {
        const drag = dragVertexRef.current;
        if (drag.started) commitVertexDrag();
        else dragVertexRef.current = null;
        return;
      }
      if (dragPoiRef.current) {
        const drag = dragPoiRef.current;
        if (drag.started) commitPoiDrag();
        else dragPoiRef.current = null;
        return;
      }
      if (freehandRef.current) {
        const raw = freehandRef.current;
        freehandRef.current = null;
        map.dragging.enable();
        const simplified = simplifySegment(raw, 5);
        layer.setState({ draftPoints: null, draftMode: null });
        if (simplified.length >= 2) propsRef.current.onDrawComplete(simplified);
        else propsRef.current.onStatusMessage('手绘轨迹太短，已忽略');
        return;
      }
      if (boxRef.current) {
        const bounds = L.latLngBounds(boxRef.current.start, boxRef.current.end);
        boxRef.current = null;
        layer.setState({ box: null });
        map.dragging.enable();
        const active = activeLayer();
        if (active) {
          const vertices = layer.verticesInBounds(bounds, active.id);
          applyBulkSelection(active.id, vertices, Boolean(event.originalEvent.shiftKey));
        }
        return;
      }
      if (lassoRef.current) {
        const polygon = lassoRef.current;
        lassoRef.current = null;
        layer.setState({ lassoPoints: null });
        map.dragging.enable();
        const active = activeLayer();
        if (active && polygon.length >= 3) {
          const vertices = layer.verticesInPolygon(polygon, active.id);
          applyBulkSelection(active.id, vertices, Boolean(event.originalEvent.shiftKey));
        }
      }
    };

    const applyBulkSelection = (layerId: string, vertices: VertexRef[], additive: boolean) => {
      if (vertices.length === 0) {
        if (!additive) propsRef.current.onSelect(null);
        return;
      }
      const existing = additive && selectionRef.current?.layerId === layerId ? selectionRef.current.vertices : [];
      propsRef.current.onSelect({ layerId, vertices: mergeVertices(existing, vertices) });
      anchorRef.current = vertices[0];
    };

    const handleDoubleClick = (event: L.LeafletMouseEvent) => {
      const currentTool = toolRef.current;
      if (currentTool === 'draw') {
        finishDraw();
        return;
      }
      if (currentTool !== 'select') return;
      const hit: HitResult | null = layer.hitTest(event.latlng, 10);
      if (hit?.kind === 'poi') {
        propsRef.current.onEditPoi(hit.layerId, hit.poi.id);
        return;
      }
      if (hit?.kind === 'track') {
        const active = activeLayer();
        if (active && active.id === hit.layerId && !active.locked) {
          const point = pointAtFraction(active.track.segments[hit.segment], hit.index, hit.fraction);
          if (point) propsRef.current.onInsertVertexAt(hit.segment, hit.index, hit.fraction);
        }
      }
    };

    map.on('click', handleClick);
    map.on('mousedown', handleMouseDown);
    map.on('mousemove', handleMouseMove);
    map.on('mouseup', handleMouseUp);
    map.on('dblclick', handleDoubleClick);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      map.off('click', handleClick);
      map.off('mousedown', handleMouseDown);
      map.off('mousemove', handleMouseMove);
      map.off('mouseup', handleMouseUp);
      map.off('dblclick', handleDoubleClick);
      layer.remove();
      canvasRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    setDraftActive(false);
    draftRef.current = [];
    freehandRef.current = null;
    boxRef.current = null;
    lassoRef.current = null;
    canvasRef.current?.setState({ draftPoints: null, draftMode: null, box: null, lassoPoints: null, snap: null });
    if (map) map.getContainer().style.cursor = tool === 'select' ? '' : 'crosshair';
  }, [tool, map]);

  useEffect(() => {
    canvasRef.current?.setState({ doc, selection });
  }, [doc, selection]);

  return (
    <div className="relative h-full w-full">
      <MapView
        view={doc.view}
        satelliteEnabled={settings.satelliteEnabled}
        labelsEnabled={settings.labelsEnabled}
        contoursEnabled={settings.contoursEnabled}
        contourOpacity={settings.contourOpacity}
        onViewChange={props.onViewChange}
        onPointerMove={props.onPointerMove}
        onStatusChange={props.onStatusChange}
        onMapReady={(instance) => {
          setMap(instance);
          (window as unknown as { __tgMap?: L.Map }).__tgMap = instance;
          props.onMapReady?.(instance);
        }}
      />
      {draftActive ? (
        <div className="absolute bottom-6 left-1/2 z-[500] flex -translate-x-1/2 items-center gap-2 rounded-lg border border-emerald-500/40 bg-slate-900/95 px-3 py-2 text-xs text-slate-200 shadow-xl">
          <span>正在绘制：双击或 Enter 完成，Esc 取消</span>
          <button
            type="button"
            className="rounded bg-emerald-500 px-2 py-1 font-semibold text-slate-950"
            onClick={() => {
              const points = draftRef.current;
              draftRef.current = [];
              setDraftActive(false);
              canvasRef.current?.setState({ draftPoints: null, draftMode: null, snap: null });
              if (points.length >= 2) props.onDrawComplete(points.map((point) => ({ ...point })));
            }}
          >
            完成
          </button>
          <button
            type="button"
            className="rounded border border-slate-600 px-2 py-1 text-slate-300"
            onClick={() => {
              draftRef.current = [];
              setDraftActive(false);
              canvasRef.current?.setState({ draftPoints: null, draftMode: null, snap: null });
            }}
          >
            取消
          </button>
        </div>
      ) : null}
    </div>
  );
}

function rangeVertices(from: VertexRef, to: VertexRef): VertexRef[] {
  if (from.segment !== to.segment) return [to];
  const low = Math.min(from.index, to.index);
  const high = Math.max(from.index, to.index);
  const vertices: VertexRef[] = [];
  for (let index = low; index <= high; index += 1) vertices.push({ segment: from.segment, index });
  return vertices;
}

function mergeVertices(a: VertexRef[], b: VertexRef[]): VertexRef[] {
  const keys = new Set(a.map((vertex) => `${vertex.segment}:${vertex.index}`));
  const merged = [...a];
  for (const vertex of b) {
    const key = `${vertex.segment}:${vertex.index}`;
    if (keys.has(key)) continue;
    keys.add(key);
    merged.push(vertex);
  }
  return merged.sort((left, right) =>
    left.segment === right.segment ? left.index - right.index : left.segment - right.segment,
  );
}

function toggleVertex(existing: VertexRef[], vertex: VertexRef): VertexRef[] {
  const key = `${vertex.segment}:${vertex.index}`;
  const has = existing.some((item) => `${item.segment}:${item.index}` === key);
  if (has) return existing.filter((item) => `${item.segment}:${item.index}` !== key);
  return mergeVertices(existing, [vertex]);
}

export function selectedRange(track: { segments: TrackPoint[][] }, selection: Selection | null) {
  if (!selection || selection.vertices.length === 0) return null;
  const sorted = [...selection.vertices].sort((a, b) =>
    a.segment === b.segment ? a.index - b.index : a.segment - b.segment,
  );
  if (sorted.some((vertex) => vertex.segment !== sorted[0].segment)) return null;
  if (sorted[sorted.length - 1].index - sorted[0].index + 1 !== sorted.length) return null;
  const segment = track.segments[sorted[0].segment];
  if (!segment) return null;
  return {
    segment: sorted[0].segment,
    start: sorted[0].index,
    end: sorted[sorted.length - 1].index,
  };
}

export function applyVertexSnapPreview(doc: PlanDocument): PlanDocument {
  return doc;
}

export function simplifyLayerTrack(doc: PlanDocument, layerId: string, tolerance: number): PlanDocument {
  return {
    ...doc,
    layers: doc.layers.map((layer) =>
      layer.id === layerId ? { ...layer, track: simplifyTrack(layer.track, tolerance) } : layer,
    ),
  };
}
