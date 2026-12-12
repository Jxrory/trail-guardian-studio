import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type {
  DependencyStatus,
  DrawAnchor,
  DrawTarget,
  PlanDocument,
  Selection,
  TrackPoint,
  VertexRef,
} from '../domain/types';
import { effectiveLayerLocked, effectiveLayerVisible } from '../domain/document';
import type { PathConnectEnds, PathEndSide } from '../domain/track';
import { bestConnectEnds, moveVertex, pathIsLocked, pathIsVisible, pathMetaAt, pointAtFraction, trackOpenEnds } from '../domain/track';
import { simplifySegment } from '../domain/geo';
import { MapView } from './MapView';
import { TrackCanvasLayer, type HitResult } from './TrackCanvasLayer';

export type EditorTool = 'select' | 'insert' | 'draw' | 'freehand' | 'poi' | 'connect';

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
  onDrawComplete: (points: TrackPoint[], anchor: DrawAnchor | null, endAnchor: DrawAnchor | null) => void;
  onAddPoi: (lat: number, lng: number) => void;
  onEditPoi: (layerId: string, poiId: string) => void;
  onMoveVertex: (layerId: string, vertex: VertexRef, lat: number, lng: number) => void;
  onMovePoi: (layerId: string, poiId: string, lat: number, lng: number) => void;
  onInsertVertexAt: (layerId: string, segment: number, index: number, fraction: number) => void;
  onConnect: (request: ConnectRequest) => void;
  connectPreset?: ConnectPreset | null;
  onStatusMessage: (message: string | null) => void;
  onMapReady?: (map: L.Map) => void;
}

export interface ConnectRequest extends PathConnectEnds {
  layerId: string;
}

export interface ConnectPreset {
  layerId: string;
  aPath: number;
  bPath: number;
  nonce: number;
}

interface ConnectTarget {
  layerId: string;
  pathIndex: number;
  end: PathEndSide;
  point: TrackPoint;
  locked: boolean;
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

interface OpenEndCandidate {
  anchor: DrawAnchor;
  lat: number;
  lng: number;
  distance: number;
}

export function EditorMap(props: EditorMapProps) {
  const { doc, settings, tool, selection } = props;
  const [map, setMap] = useState<L.Map | null>(null);
  const [draftActive, setDraftActive] = useState(false);
  const [anchorPicker, setAnchorPicker] = useState<{ candidates: OpenEndCandidate[]; mode: 'start' | 'end' } | null>(null);
  const [connectPreview, setConnectPreview] = useState<ConnectRequest | null>(null);
  const canvasRef = useRef<TrackCanvasLayer | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const drawTargetRef = useRef<DrawTarget>(props.drawTarget);
  drawTargetRef.current = props.drawTarget;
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
  const connectFirstRef = useRef<ConnectTarget | null>(null);
  const connectStarterRef = useRef<(preset: ConnectPreset) => void>(() => undefined);
  const pressRef = useRef<{ point: L.Point; latlng: L.LatLng } | null>(null);
  const suppressClickRef = useRef(false);
  const snapRef = useRef<{ lat: number; lng: number } | null>(null);
  const drawAnchorRef = useRef<DrawAnchor | null>(null);
  const drawEndAnchorRef = useRef<DrawAnchor | null>(null);
  const anchorPickerRef = useRef<{ candidates: OpenEndCandidate[]; mode: 'start' | 'end' } | null>(null);
  anchorPickerRef.current = anchorPicker;
  const spaceRef = useRef(false);

  useEffect(() => {
    if (!map) return;
    const layer = new TrackCanvasLayer();
    canvasRef.current = layer;
    layer.addTo(map);
    layer.setState({ doc: docRef.current, selection: selectionRef.current });
    map.doubleClickZoom.disable();

    const activeLayer = () => docRef.current.layers.find((item) => item.id === docRef.current.activeLayerId);

    const resetConnect = () => {
      connectFirstRef.current = null;
      setConnectPreview(null);
      layer.setState({ connectStart: null, connectPreview: null });
    };

    const showConnectPreview = (layerId: string, aPath: number, bPath: number) => {
      const layerOfConnect = docRef.current.layers.find((item) => item.id === layerId);
      if (!layerOfConnect) return false;
      const ends = bestConnectEnds(layerOfConnect.track, aPath, bPath);
      if (!ends) return false;
      const request: ConnectRequest = { layerId, ...ends };
      connectFirstRef.current = null;
      setConnectPreview(request);
      layer.setState({
        connectStart: null,
        connectPreview: {
          from: { lat: ends.from.lat, lng: ends.from.lng },
          to: { lat: ends.to.lat, lng: ends.to.lng },
          warning: ends.distanceMeters > 200,
        },
      });
      return true;
    };

    const findConnectTarget = (latlng: L.LatLng): ConnectTarget | null => {
      const target = map.latLngToContainerPoint(latlng);
      let best: (ConnectTarget & { distance: number }) | null = null;
      for (const layerOfConnect of docRef.current.layers) {
        if (!effectiveLayerVisible(docRef.current, layerOfConnect)) continue;
        for (const [segmentIndex, segment] of layerOfConnect.track.segments.entries()) {
          if (
            segment.length < 2 ||
            !pathIsVisible(layerOfConnect.track, segmentIndex)
          ) {
            continue;
          }
          if (
            segment[0].lat === segment[segment.length - 1].lat &&
            segment[0].lng === segment[segment.length - 1].lng
          ) {
            continue;
          }
          for (const end of ['start', 'end'] as const) {
            const point = end === 'start' ? segment[0] : segment[segment.length - 1];
            const screen = map.latLngToContainerPoint([point.lat, point.lng]);
            const distance = Math.hypot(screen.x - target.x, screen.y - target.y);
            if (distance <= SNAP_PX + 4 && (!best || distance < best.distance)) {
              best = {
                layerId: layerOfConnect.id,
                pathIndex: segmentIndex,
                end,
                point,
                distance,
                locked:
                  effectiveLayerLocked(docRef.current, layerOfConnect) ||
                  pathIsLocked(layerOfConnect.track, segmentIndex),
              };
            }
          }
        }
      }
      return best
        ? {
            layerId: best.layerId,
            pathIndex: best.pathIndex,
            end: best.end,
            point: best.point,
            locked: best.locked,
          }
        : null;
    };

    connectStarterRef.current = (preset) => {
      const layerOfConnect = docRef.current.layers.find((item) => item.id === preset.layerId);
      if (!layerOfConnect) return;
      if (effectiveLayerLocked(docRef.current, layerOfConnect)) {
        propsRef.current.onStatusMessage('图层或所在组已锁定，解锁后才能连接');
        return;
      }
      if (!showConnectPreview(preset.layerId, preset.aPath, preset.bPath)) {
        propsRef.current.onStatusMessage('这两条路径没有可连接的开放端点');
      }
    };

    const findSnap = (latlng: L.LatLng, zoom: number): { lat: number; lng: number } | null => {
      const target = map.latLngToContainerPoint(latlng);
      let best: { lat: number; lng: number; distance: number } | null = null;
      for (const layer of docRef.current.layers) {
        if (!effectiveLayerVisible(docRef.current, layer)) continue;
        for (const [segmentIndex, segment] of layer.track.segments.entries()) {
          if (!pathIsVisible(layer.track, segmentIndex)) continue;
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

    const findOpenEndCandidates = (latlng: L.LatLng): OpenEndCandidate[] => {
      if (drawTargetRef.current !== 'current') return [];
      const active = activeLayer();
      if (!active || effectiveLayerLocked(docRef.current, active)) return [];
      const target = map.latLngToContainerPoint(latlng);
      return trackOpenEnds(active.track)
        .filter(
          (openEnd) =>
            pathIsVisible(active.track, openEnd.segment) &&
            !pathIsLocked(active.track, openEnd.segment),
        )
        .map((openEnd) => {
          const screen = map.latLngToContainerPoint([openEnd.point.lat, openEnd.point.lng]);
          return {
            anchor: {
              layerId: active.id,
              segment: openEnd.segment,
              end: openEnd.end,
            } satisfies DrawAnchor,
            lat: openEnd.point.lat,
            lng: openEnd.point.lng,
            distance: Math.hypot(screen.x - target.x, screen.y - target.y),
          };
        })
        .filter((candidate) => candidate.distance <= SNAP_PX)
        .sort((a, b) => a.distance - b.distance);
    };

    const isAmbiguousAnchor = (candidates: OpenEndCandidate[]): boolean =>
      candidates.length > 1 && candidates[1].distance - candidates[0].distance < 4;

    const findPathPointSnap = (latlng: L.LatLng): { lat: number; lng: number } | null => {
      const active = activeLayer();
      if (!active || map.getZoom() < 13) return null;
      const target = map.latLngToContainerPoint(latlng);
      let best: { lat: number; lng: number; distance: number } | null = null;

      const consider = (candidate: L.LatLng, distance: number) => {
        if (distance > SNAP_PX || (best && distance >= best.distance)) return;
        best = { lat: candidate.lat, lng: candidate.lng, distance };
      };

      for (const [segmentIndex, segment] of active.track.segments.entries()) {
        if (!pathIsVisible(active.track, segmentIndex) || pathIsLocked(active.track, segmentIndex)) {
          continue;
        }
        for (let index = 0; index < segment.length; index += 1) {
          const point = segment[index];
          const screen = map.latLngToContainerPoint([point.lat, point.lng]);
          consider(L.latLng(point.lat, point.lng), screen.distanceTo(target));
          if (index === 0) continue;
          const previous = segment[index - 1];
          const a = map.latLngToContainerPoint([previous.lat, previous.lng]);
          const b = screen;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const lengthSquared = dx * dx + dy * dy;
          if (lengthSquared === 0) continue;
          const t = Math.max(0, Math.min(1, ((target.x - a.x) * dx + (target.y - a.y) * dy) / lengthSquared));
          const closest = L.point(a.x + dx * t, a.y + dy * t);
          const latlngAt = map.containerPointToLatLng(closest);
          consider(latlngAt, closest.distanceTo(target));
        }
      }

      const result = best as { lat: number; lng: number; distance: number } | null;
      return result ? { lat: result.lat, lng: result.lng } : null;
    };

    const previewCandidates = (candidates: OpenEndCandidate[]) => {
      layer.setState({
        snapCandidates: candidates.map((candidate, index) => ({
          lat: candidate.lat,
          lng: candidate.lng,
          primary: index === 0,
        })),
        snap: null,
      });
    };

    const updateCursor = (latlng?: L.LatLng) => {
      const container = map.getContainer();
      if (dragVertexRef.current || dragPoiRef.current) {
        container.style.cursor = 'grabbing';
        return;
      }
      if (
        toolRef.current === 'draw' ||
        toolRef.current === 'freehand' ||
        toolRef.current === 'poi' ||
        toolRef.current === 'insert' ||
        toolRef.current === 'connect'
      ) {
        container.style.cursor = 'crosshair';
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

    const resetDrawState = () => {
      draftRef.current = [];
      setDraftActive(false);
      setAnchorPicker(null);
      drawAnchorRef.current = null;
      drawEndAnchorRef.current = null;
      snapRef.current = null;
      layer.setState({ draftPoints: null, draftMode: null, snap: null, snapCandidates: null });
    };

    const finishDraw = () => {
      const points = draftRef.current;
      const anchor = drawAnchorRef.current;
      const endAnchor = drawEndAnchorRef.current;
      resetDrawState();
      if (points.length < 2) {
        if (points.length === 1) propsRef.current.onStatusMessage('至少需要两个点才能生成轨迹');
        return;
      }
      propsRef.current.onDrawComplete(points.map((point) => ({ ...point })), anchor, endAnchor);
    };

    const cancelDraw = () => {
      resetDrawState();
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
        resetConnect();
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
      if (currentTool === 'connect') {
        if (connectPreview) return;
        const hit = findConnectTarget(event.latlng);
        if (!hit) {
          propsRef.current.onStatusMessage('请点击路径端点附近选择要连接的路径');
          return;
        }
        if (hit.locked) {
          propsRef.current.onStatusMessage('该路径或图层已锁定，解锁后才能连接');
          return;
        }
        const first = connectFirstRef.current;
        if (!first) {
          connectFirstRef.current = hit;
          layer.setState({ connectStart: { lat: hit.point.lat, lng: hit.point.lng }, connectPreview: null });
          propsRef.current.onStatusMessage('已选择第一条路径，请点击第二条路径的端点');
          return;
        }
        if (first.layerId !== hit.layerId) {
          propsRef.current.onStatusMessage('只能在同一图层内连接两条路径');
          return;
        }
        if (first.pathIndex === hit.pathIndex && first.end === hit.end) {
          propsRef.current.onStatusMessage('请选择另一条路径或同一路径的另一端');
          return;
        }
        const layerOfConnect = docRef.current.layers.find((item) => item.id === hit.layerId);
        if (!layerOfConnect) return;
        const ends = bestConnectEnds(layerOfConnect.track, first.pathIndex, hit.pathIndex);
        if (!ends) {
          propsRef.current.onStatusMessage('这两条路径没有可连接的开放端点');
          return;
        }
        if (ends.distanceMeters > 5000) {
          resetConnect();
          propsRef.current.onStatusMessage('端点距离超过 5 km，不能直线连接；请改用手绘');
          return;
        }
        const request: ConnectRequest = { layerId: hit.layerId, ...ends };
        setConnectPreview(request);
        layer.setState({
          connectStart: null,
          connectPreview: {
            from: { lat: ends.from.lat, lng: ends.from.lng },
            to: { lat: ends.to.lat, lng: ends.to.lng },
            warning: ends.distanceMeters > 200,
          },
        });
        propsRef.current.onStatusMessage(
          ends.distanceMeters > 200
            ? `较长直线连接 ${Math.round(ends.distanceMeters)} m，请确认`
            : `准备连接 ${Math.round(ends.distanceMeters)} m`,
        );
        return;
      }
      if (currentTool === 'draw') {
        if (anchorPickerRef.current) return;

        drawEndAnchorRef.current = null;
        if (drawTargetRef.current === 'current') {
          const active = activeLayer();
          if (active && effectiveLayerLocked(docRef.current, active)) {
            propsRef.current.onStatusMessage('该图层已锁定，解锁后才能续画');
            return;
          }
          const candidates = findOpenEndCandidates(event.latlng);
          const firstPoint = draftRef.current.length === 0;
          if (isAmbiguousAnchor(candidates)) {
            const picker = { candidates, mode: firstPoint ? ('start' as const) : ('end' as const) };
            setAnchorPicker(picker);
            previewCandidates(candidates);
            return;
          }

          const chosen = candidates[0] ?? null;
          const interior = chosen ? null : findPathPointSnap(event.latlng);
          const point: TrackPoint = {
            lat: chosen?.lat ?? interior?.lat ?? event.latlng.lat,
            lng: chosen?.lng ?? interior?.lng ?? event.latlng.lng,
            ele: null,
            time: null,
          };
          if (firstPoint) {
            drawAnchorRef.current = chosen?.anchor ?? null;
            drawEndAnchorRef.current = null;
          } else {
            drawEndAnchorRef.current = chosen?.anchor ?? null;
          }
          draftRef.current = [...draftRef.current, point];
          setDraftActive(true);
          snapRef.current = null;
          layer.setState({
            draftPoints: draftRef.current,
            draftMode: 'click',
            snap: null,
            snapCandidates: null,
          });
          return;
        }

        const snapped = findSnap(event.latlng, map.getZoom());
        drawAnchorRef.current = null;
        const point: TrackPoint = {
          lat: snapped?.lat ?? event.latlng.lat,
          lng: snapped?.lng ?? event.latlng.lng,
          ele: null,
          time: null,
        };
        draftRef.current = [...draftRef.current, point];
        setDraftActive(true);
        snapRef.current = null;
        layer.setState({ draftPoints: draftRef.current, draftMode: 'click', snap: null, snapCandidates: null });
        return;
      }
      if (currentTool === 'poi') {
        propsRef.current.onAddPoi(event.latlng.lat, event.latlng.lng);
        return;
      }
      if (currentTool === 'insert') {
        const active = activeLayer();
        if (!active) {
          propsRef.current.onStatusMessage('请先在左侧选择一个图层');
          return;
        }
        if (effectiveLayerLocked(docRef.current, active)) {
          propsRef.current.onStatusMessage('该图层已锁定，解锁后才能加点');
          return;
        }
        const hit = layer.hitTest(event.latlng, 12);
        if (hit?.kind === 'vertex' && hit.layerId === active.id) {
          propsRef.current.onSelect({ layerId: active.id, vertices: [hit.vertex] });
          anchorRef.current = hit.vertex;
          propsRef.current.onStatusMessage('该位置已有轨迹点，已选中它');
          return;
        }
        if (
          hit?.kind === 'track' &&
          hit.layerId === active.id &&
          pathIsLocked(active.track, hit.segment)
        ) {
          propsRef.current.onStatusMessage('该路径已锁定，解锁后才能加点');
          return;
        }
        if (hit?.kind === 'track' && hit.layerId === active.id) {
          const vertex: VertexRef = { segment: hit.segment, index: hit.index + 1 };
          propsRef.current.onInsertVertexAt(active.id, hit.segment, hit.index, hit.fraction);
          propsRef.current.onSelect({ layerId: active.id, vertices: [vertex] });
          anchorRef.current = vertex;
          layer.setState({ insertPreview: null });
          propsRef.current.onStatusMessage('已插入轨迹点，可拖动调整');
          return;
        }
        if (hit && hit.kind !== 'poi') {
          propsRef.current.onStatusMessage('只能为活动图层加点：请先在左侧选择该图层');
          return;
        }
        propsRef.current.onStatusMessage('请点击活动图层的轨迹线');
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
        setAnchorPicker(null);
        drawEndAnchorRef.current = null;
        if (drawTargetRef.current === 'current') {
          const active = activeLayer();
          if (active && effectiveLayerLocked(docRef.current, active)) {
            propsRef.current.onStatusMessage('该图层已锁定，解锁后才能续画');
            return;
          }
          const candidates = findOpenEndCandidates(event.latlng);
          if (isAmbiguousAnchor(candidates)) {
            propsRef.current.onStatusMessage('多个开放端点过近，已取最近；可改用点击连线精确选择');
          }
          const chosen = candidates[0] ?? null;
          drawAnchorRef.current = chosen?.anchor ?? null;
          const interior = chosen ? null : findPathPointSnap(event.latlng);
          const start = chosen
            ? { lat: chosen.lat, lng: chosen.lng, ele: null, time: null }
            : {
                lat: interior?.lat ?? event.latlng.lat,
                lng: interior?.lng ?? event.latlng.lng,
                ele: null,
                time: null,
              };
          freehandRef.current = [start];
          map.dragging.disable();
          layer.setState({ draftPoints: freehandRef.current, draftMode: 'freehand', snapCandidates: null });
          return;
        }
        drawAnchorRef.current = null;
        drawEndAnchorRef.current = null;
        const snapped = findSnap(event.latlng, map.getZoom());
        freehandRef.current = [
          {
            lat: snapped?.lat ?? event.latlng.lat,
            lng: snapped?.lng ?? event.latlng.lng,
            ele: null,
            time: null,
          },
        ];
        map.dragging.disable();
        layer.setState({ draftPoints: freehandRef.current, draftMode: 'freehand', snapCandidates: null });
        return;
      }
      if (currentTool !== 'select' && currentTool !== 'insert') return;
      const hit = layer.hitTest(event.latlng, 8);
      if (hit?.kind === 'vertex') {
        const active = activeLayer();
        if (
          active &&
          active.id === hit.layerId &&
          !effectiveLayerLocked(docRef.current, active) &&
          !pathIsLocked(active.track, hit.vertex.segment) &&
          !event.originalEvent.shiftKey &&
          !event.originalEvent.ctrlKey &&
          !event.originalEvent.metaKey
        ) {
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
      if (currentTool !== 'select') return;
      if (hit?.kind === 'poi') {
        const layerOfPoi = docRef.current.layers.find((item) => item.id === hit.layerId);
        if (layerOfPoi && !effectiveLayerLocked(docRef.current, layerOfPoi)) {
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
      if (toolRef.current === 'draw' || toolRef.current === 'freehand') {
        if (drawTargetRef.current === 'current') {
          const candidates = findOpenEndCandidates(event.latlng);
          previewCandidates(candidates);
          snapRef.current = candidates[0] ? { lat: candidates[0].lat, lng: candidates[0].lng } : null;
        } else {
          const snap = findSnap(event.latlng, map.getZoom());
          snapRef.current = snap;
          layer.setState({ snap, snapCandidates: null });
        }
        return;
      }
      if (toolRef.current === 'insert') {
        const active = activeLayer();
        const hit = layer.hitTest(event.latlng, 12);
        if (
          active &&
          !effectiveLayerLocked(docRef.current, active) &&
          hit?.kind === 'track' &&
          hit.layerId === active.id &&
          !pathIsLocked(active.track, hit.segment)
        ) {
          const point = pointAtFraction(active.track.segments[hit.segment], hit.index, hit.fraction);
          layer.setState({ insertPreview: point ? { lat: point.lat, lng: point.lng } : null });
        } else {
          layer.setState({ insertPreview: null });
        }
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
        if (simplified.length >= 2) {
          const last = simplified[simplified.length - 1];
          if (drawTargetRef.current === 'current') {
            const candidates = findOpenEndCandidates(L.latLng(last.lat, last.lng));
            const chosen = candidates[0] ?? null;
            if (chosen) {
              simplified[simplified.length - 1] = {
                ...last,
                lat: chosen.lat,
                lng: chosen.lng,
              };
            } else {
              const interior = findPathPointSnap(L.latLng(last.lat, last.lng));
              if (interior) {
                simplified[simplified.length - 1] = { ...last, lat: interior.lat, lng: interior.lng };
              }
            }
          } else {
            const snapped = findSnap(L.latLng(last.lat, last.lng), map.getZoom());
            if (snapped) {
              simplified[simplified.length - 1] = { ...last, lat: snapped.lat, lng: snapped.lng };
            }
          }
        }
        const anchor = drawAnchorRef.current;
        const endAnchor = drawEndAnchorRef.current;
        resetDrawState();
        if (simplified.length >= 2) {
          propsRef.current.onDrawComplete(simplified, anchor, endAnchor);
        } else {
          propsRef.current.onStatusMessage('手绘轨迹太短，已忽略');
        }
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
        if (
          active &&
          active.id === hit.layerId &&
          !effectiveLayerLocked(docRef.current, active) &&
          !pathIsLocked(active.track, hit.segment)
        ) {
          const point = pointAtFraction(active.track.segments[hit.segment], hit.index, hit.fraction);
          if (point) {
            const vertex: VertexRef = { segment: hit.segment, index: hit.index + 1 };
            propsRef.current.onInsertVertexAt(hit.layerId, hit.segment, hit.index, hit.fraction);
            propsRef.current.onSelect({ layerId: hit.layerId, vertices: [vertex] });
            anchorRef.current = vertex;
            layer.setState({ insertPreview: null });
          }
        }
      }
    };

    map.on('click', handleClick);
    map.on('mousedown', handleMouseDown);
    map.on('mousemove', handleMouseMove);
    map.on('mouseup', handleMouseUp);
    map.on('dblclick', handleDoubleClick);

    return () => {
      connectStarterRef.current = () => undefined;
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
    setAnchorPicker(null);
    draftRef.current = [];
    drawAnchorRef.current = null;
    freehandRef.current = null;
    boxRef.current = null;
    lassoRef.current = null;
    canvasRef.current?.setState({
      draftPoints: null,
      draftMode: null,
      box: null,
      lassoPoints: null,
      snap: null,
      snapCandidates: null,
    });
    if (map) map.getContainer().style.cursor = tool === 'select' ? '' : 'crosshair';
  }, [tool, props.drawTarget, map]);

  const cancelConnect = () => {
    connectFirstRef.current = null;
    setConnectPreview(null);
    canvasRef.current?.setState({ connectStart: null, connectPreview: null });
  };

  const chooseAnchor = (candidate: OpenEndCandidate) => {
    const mode = anchorPicker?.mode ?? 'start';
    if (mode === 'start') {
      drawAnchorRef.current = candidate.anchor;
      draftRef.current = [{ lat: candidate.lat, lng: candidate.lng, ele: null, time: null }];
    } else {
      draftRef.current = [
        ...draftRef.current,
        { lat: candidate.lat, lng: candidate.lng, ele: null, time: null },
      ];
    }
    setDraftActive(true);
    setAnchorPicker(null);
    canvasRef.current?.setState({
      draftPoints: draftRef.current,
      draftMode: 'click',
      snap: null,
      snapCandidates: null,
    });
  };

  useEffect(() => {
    canvasRef.current?.setState({ doc, selection });
  }, [doc, selection]);

  useEffect(() => {
    if (tool !== 'insert') canvasRef.current?.setState({ insertPreview: null });
    if (tool !== 'connect') {
      connectFirstRef.current = null;
      setConnectPreview(null);
      canvasRef.current?.setState({ connectStart: null, connectPreview: null });
    }
  }, [tool]);

  useEffect(() => {
    if (props.connectPreset) connectStarterRef.current(props.connectPreset);
  }, [props.connectPreset?.nonce]);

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
      {tool === 'connect' && !connectPreview ? (
        <div
          className="pointer-events-none absolute bottom-6 left-1/2 z-[500] -translate-x-1/2 rounded-lg border border-emerald-500/40 bg-slate-900/95 px-3 py-1.5 text-xs text-slate-200 shadow-xl"
          data-testid="connect-hint"
        >
          点击第一条路径的端点，再点击第二条路径的端点；两端会自动取最近组合
        </div>
      ) : null}
      {tool === 'insert' ? (
        <div
          className="pointer-events-none absolute bottom-6 left-1/2 z-[500] -translate-x-1/2 rounded-lg border border-emerald-500/40 bg-slate-900/95 px-3 py-1.5 text-xs text-slate-200 shadow-xl"
          data-testid="insert-hint"
        >
          点击活动图层的轨迹线插入轨迹点；悬停显示插入位置
        </div>
      ) : null}
      {anchorPicker ? (
        <div
          className="absolute bottom-20 left-1/2 z-[500] w-[min(34rem,calc(100%-2rem))] -translate-x-1/2 rounded-lg border border-amber-500/50 bg-slate-900/95 p-3 text-xs text-slate-200 shadow-xl"
          data-testid="anchor-picker"
        >
          <p className="mb-2">
            {anchorPicker.mode === 'start'
              ? '多个开放端点距离过近，请选择续画起点：'
              : '多个开放端点距离过近，请选择终点锚点：'}
          </p>
          <div className="flex flex-wrap gap-2">
            {anchorPicker.candidates.map((candidate) => {
              const layer = doc.layers.find((item) => item.id === candidate.anchor.layerId);
              const name =
                pathMetaAt(layer?.track ?? { segments: [] }, candidate.anchor.segment)?.name ??
                `路径 ${candidate.anchor.segment + 1}`;
              return (
                <button
                  key={`${candidate.anchor.segment}-${candidate.anchor.end}`}
                  type="button"
                  onClick={() => chooseAnchor(candidate)}
                  className="rounded border border-emerald-500/50 px-2 py-1 text-emerald-200 hover:bg-emerald-500/10"
                >
                  {name} · {candidate.anchor.end === 'start' ? '头部' : '尾部'} · {Math.round(candidate.distance)}px
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setAnchorPicker(null);
                canvasRef.current?.setState({ snapCandidates: null });
              }}
              className="rounded border border-slate-600 px-2 py-1 text-slate-300"
            >
              取消
            </button>
          </div>
        </div>
      ) : null}
      {connectPreview ? (
        <div
          className={`absolute bottom-20 left-1/2 z-[500] w-[min(30rem,calc(100%-2rem))] -translate-x-1/2 rounded-xl border p-3 text-xs shadow-xl ${
            connectPreview.distanceMeters > 200
              ? 'border-amber-500/60 bg-amber-950/90 text-amber-100'
              : 'border-emerald-500/50 bg-slate-900/95 text-slate-200'
          }`}
          data-testid="connect-preview"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium" data-testid="connect-distance">
                {connectPreview.aPath === connectPreview.bPath
                  ? '将形成闭合环'
                  : `连接两条路径：${connectPreview.distanceMeters < 1000
                      ? `${Math.round(connectPreview.distanceMeters)} m`
                      : `${(connectPreview.distanceMeters / 1000).toFixed(2)} km`}`}
              </p>
              {connectPreview.distanceMeters <= 1 ? (
                <p className="mt-1 text-[11px] text-slate-400">端点重合，将合并并去除重复接点。</p>
              ) : connectPreview.distanceMeters > 200 ? (
                <p className="mt-1 text-[11px] text-amber-200" data-testid="connect-warning">
                  较长直线连接，不代表真实路径。超过 5 km 将被拒绝。
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 gap-1.5">
              <button
                type="button"
                data-testid="connect-cancel"
                onClick={cancelConnect}
                className="rounded border border-slate-600 px-2 py-1 text-slate-300 hover:bg-slate-800"
              >
                取消
              </button>
              <button
                type="button"
                data-testid="connect-confirm"
                onClick={() => {
                  const request = connectPreview;
                  cancelConnect();
                  props.onConnect(request);
                }}
                className={`rounded px-2 py-1 font-semibold ${
                  connectPreview.distanceMeters > 200
                    ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                    : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                }`}
              >
                {connectPreview.aPath === connectPreview.bPath
                  ? '闭合成环'
                  : connectPreview.distanceMeters <= 200
                    ? '连接'
                    : '仍要连接'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {draftActive ? (
        <div className="absolute bottom-6 left-1/2 z-[500] flex -translate-x-1/2 items-center gap-2 rounded-lg border border-emerald-500/40 bg-slate-900/95 px-3 py-2 text-xs text-slate-200 shadow-xl">
          <span>正在绘制：双击或 Enter 完成，Esc 取消</span>
          <button
            type="button"
            className="rounded bg-emerald-500 px-2 py-1 font-semibold text-slate-950"
            onClick={() => {
              const points = draftRef.current;
              const anchor = drawAnchorRef.current;
              const endAnchor = drawEndAnchorRef.current;
              draftRef.current = [];
              drawAnchorRef.current = null;
              drawEndAnchorRef.current = null;
              setDraftActive(false);
              canvasRef.current?.setState({ draftPoints: null, draftMode: null, snap: null, snapCandidates: null });
              if (points.length >= 2) props.onDrawComplete(points.map((point) => ({ ...point })), anchor, endAnchor);
            }}
          >
            完成
          </button>
          <button
            type="button"
            className="rounded border border-slate-600 px-2 py-1 text-slate-300"
            onClick={() => {
              draftRef.current = [];
              drawAnchorRef.current = null;
              setDraftActive(false);
              canvasRef.current?.setState({ draftPoints: null, draftMode: null, snap: null, snapCandidates: null });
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
