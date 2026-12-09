import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { DependencyStatus } from '../domain/types';
import { CachedTileLayer } from './cachedTileLayer';
import { ContourTileLayer } from './contour';
import {
  ESRI_ATTRIBUTION,
  LABELS_URL,
  MAX_SATELLITE_ZOOM,
  SATELLITE_URL,
} from './sources';

interface MapViewProps {
  view: { lat: number; lng: number; zoom: number };
  satelliteEnabled: boolean;
  labelsEnabled: boolean;
  contoursEnabled: boolean;
  contourOpacity: number;
  onViewChange: (view: { lat: number; lng: number; zoom: number }) => void;
  onPointerMove: (coords: { lat: number; lng: number } | null) => void;
  onStatusChange: (status: DependencyStatus) => void;
  onMapReady?: (map: L.Map) => void;
}

type TileState = 'loading' | 'ready' | 'error';

export function MapView({
  view,
  satelliteEnabled,
  labelsEnabled,
  contoursEnabled,
  contourOpacity,
  onViewChange,
  onPointerMove,
  onStatusChange,
  onMapReady,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const satelliteRef = useRef<CachedTileLayer | null>(null);
  const labelsRef = useRef<CachedTileLayer | null>(null);
  const contourRef = useRef<ContourTileLayer | null>(null);
  const satelliteState = useRef<TileState>('loading');
  const labelsState = useRef<TileState>('loading');
  const [contourState, setContourState] = useState<TileState>('loading');
  const viewRef = useRef(view);
  const callbacks = useRef({ onViewChange, onPointerMove, onStatusChange, onMapReady });
  viewRef.current = view;
  callbacks.current = { onViewChange, onPointerMove, onStatusChange, onMapReady };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [viewRef.current.lat, viewRef.current.lng],
      zoom: viewRef.current.zoom,
      zoomControl: false,
      attributionControl: true,
      minZoom: 3,
      maxZoom: MAX_SATELLITE_ZOOM,
      worldCopyJump: true,
    });
    mapRef.current = map;
    L.control.zoom({ position: 'topright' }).addTo(map);

    const emitStatus = () => {
      callbacks.current.onStatusChange({
        satellite: satelliteEnabledRef.current ? satelliteState.current : 'ready',
        labels: labelsEnabledRef.current ? labelsState.current : 'ready',
        contours: contoursEnabledRef.current ? contourStateRef.current : 'idle',
      });
    };

    const satellite = new CachedTileLayer(SATELLITE_URL, {
      maxZoom: MAX_SATELLITE_ZOOM,
      maxNativeZoom: MAX_SATELLITE_ZOOM,
      attribution: ESRI_ATTRIBUTION,
      keepBuffer: 3,
    });
    satellite.on('loading', () => {
      satelliteState.current = 'loading';
      emitStatus();
    });
    satellite.on('tileload', () => {
      if (satelliteState.current !== 'ready') {
        satelliteState.current = 'ready';
        emitStatus();
      }
    });
    satellite.on('tileerror', () => {
      if (satelliteState.current === 'loading') {
        satelliteState.current = 'error';
        emitStatus();
      }
    });

    const labels = new CachedTileLayer(LABELS_URL, {
      maxZoom: MAX_SATELLITE_ZOOM,
      maxNativeZoom: MAX_SATELLITE_ZOOM,
      attribution: '',
      opacity: 0.92,
      keepBuffer: 3,
    });
    labels.on('loading', () => {
      labelsState.current = 'loading';
      emitStatus();
    });
    labels.on('tileload', () => {
      if (labelsState.current !== 'ready') {
        labelsState.current = 'ready';
        emitStatus();
      }
    });
    labels.on('tileerror', () => {
      if (labelsState.current === 'loading') {
        labelsState.current = 'error';
        emitStatus();
      }
    });

    const contours = new ContourTileLayer({
      opacity: contourOpacityRef.current,
      onStatusChange: (status) => {
        contourStateRef.current = status;
        setContourState(contourStateRef.current);
        emitStatus();
      },
    });

    satelliteRef.current = satellite;
    labelsRef.current = labels;
    contourRef.current = contours;

    if (satelliteEnabledRef.current) satellite.addTo(map);
    if (labelsEnabledRef.current) labels.addTo(map);
    if (contoursEnabledRef.current) contours.addTo(map);
    setContourState('loading');

    map.on('moveend', () => {
      const center = map.getCenter();
      callbacks.current.onViewChange({ lat: center.lat, lng: center.lng, zoom: map.getZoom() });
    });
    map.on('mousemove', (event: L.LeafletMouseEvent) => {
      callbacks.current.onPointerMove({ lat: event.latlng.lat, lng: event.latlng.lng });
    });
    map.on('mouseout', () => callbacks.current.onPointerMove(null));

    callbacks.current.onMapReady?.(map);
    emitStatus();

    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      satelliteRef.current = null;
      labelsRef.current = null;
      contourRef.current = null;
    };
    // Map instance is created once; later updates are handled by effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const satelliteEnabledRef = useRef(satelliteEnabled);
  const labelsEnabledRef = useRef(labelsEnabled);
  const contoursEnabledRef = useRef(contoursEnabled);
  const contourOpacityRef = useRef(contourOpacity);
  const contourStateRef = useRef<TileState>('loading');
  satelliteEnabledRef.current = satelliteEnabled;
  labelsEnabledRef.current = labelsEnabled;
  contoursEnabledRef.current = contoursEnabled;
  contourOpacityRef.current = contourOpacity;
  contourStateRef.current = contourState;

  useEffect(() => {
    const map = mapRef.current;
    const satellite = satelliteRef.current;
    if (!map || !satellite) return;
    if (satelliteEnabled && !map.hasLayer(satellite)) satellite.addTo(map);
    if (!satelliteEnabled && map.hasLayer(satellite)) map.removeLayer(satellite);
  }, [satelliteEnabled]);

  useEffect(() => {
    const map = mapRef.current;
    const labels = labelsRef.current;
    if (!map || !labels) return;
    if (labelsEnabled && !map.hasLayer(labels)) labels.addTo(map);
    if (!labelsEnabled && map.hasLayer(labels)) map.removeLayer(labels);
  }, [labelsEnabled]);

  useEffect(() => {
    const map = mapRef.current;
    const contours = contourRef.current;
    if (!map || !contours) return;
    if (contoursEnabled && !map.hasLayer(contours)) {
      contours.addTo(map);
      contourStateRef.current = 'loading';
      setContourState('loading');
    }
    if (!contoursEnabled && map.hasLayer(contours)) map.removeLayer(contours);
  }, [contoursEnabled]);

  useEffect(() => {
    contourRef.current?.setOpacity(contourOpacity);
  }, [contourOpacity]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const center = map.getCenter();
    const moved = Math.abs(center.lat - view.lat) > 1e-6 || Math.abs(center.lng - view.lng) > 1e-6 || map.getZoom() !== view.zoom;
    if (!moved) return;
    map.setView([view.lat, view.lng], view.zoom, { animate: false });
  }, [view]);

  return <div ref={containerRef} className="h-full w-full" data-testid="map-canvas" />;
}

export function dependencyLabel(status: DependencyStatus) {
  return {
    satellite:
      status.satellite === 'ready' ? '影像就绪' : status.satellite === 'loading' ? '影像加载中' : '影像不可用',
    labels:
      status.labels === 'ready' ? '注记就绪' : status.labels === 'loading' ? '注记加载中' : '注记不可用',
    contours:
      status.contours === 'ready'
        ? '等高线就绪'
        : status.contours === 'loading'
          ? '等高线生成中'
          : status.contours === 'error'
            ? '等高线加载失败'
            : '等高线已关闭',
  };
}
