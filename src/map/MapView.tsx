import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { DependencyStatus } from '../domain/types';
import { CachedTileLayer } from './cachedTileLayer';
import { ContourCanvasLayer } from './contour';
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
  const contourRef = useRef<ContourCanvasLayer | null>(null);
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
      // Animated zoom ends on a Leaflet timeout that outlives map.remove(),
      // which throws `_leaflet_pos of undefined` if the editor closes mid-zoom.
      // Canvas-based overlay redraw makes the animation visually redundant.
      zoomAnimation: false,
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

    // Only surface "loading" after a short grace period. Leaflet emits
    // `loading` for every batch of tiles, so setting it immediately would flip
    // the status back to "loading" for the whole time the map is populating,
    // even after the first rows have already painted.
    let satelliteLoadingTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleSatelliteLoading = () => {
      if (satelliteLoadingTimer) return;
      satelliteLoadingTimer = setTimeout(() => {
        satelliteLoadingTimer = null;
        satelliteState.current = 'loading';
        emitStatus();
      }, 350);
    };
    const clearSatelliteLoading = () => {
      if (!satelliteLoadingTimer) return;
      clearTimeout(satelliteLoadingTimer);
      satelliteLoadingTimer = null;
    };

    const satellite = new CachedTileLayer(SATELLITE_URL, {
      maxZoom: MAX_SATELLITE_ZOOM,
      maxNativeZoom: MAX_SATELLITE_ZOOM,
      attribution: ESRI_ATTRIBUTION,
      keepBuffer: 0,
      updateWhenIdle: true,
    });
    satellite.on('loading', scheduleSatelliteLoading);
    satellite.on('tileload', () => {
      clearSatelliteLoading();
      if (satelliteState.current !== 'ready') {
        satelliteState.current = 'ready';
        emitStatus();
      }
    });
    satellite.on('tileerror', () => {
      clearSatelliteLoading();
      if (satelliteState.current !== 'ready') {
        satelliteState.current = 'error';
        emitStatus();
      }
    });

    let labelsLoadingTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleLabelsLoading = () => {
      if (labelsLoadingTimer) return;
      labelsLoadingTimer = setTimeout(() => {
        labelsLoadingTimer = null;
        labelsState.current = 'loading';
        emitStatus();
      }, 350);
    };
    const clearLabelsLoading = () => {
      if (!labelsLoadingTimer) return;
      clearTimeout(labelsLoadingTimer);
      labelsLoadingTimer = null;
    };

    const labels = new CachedTileLayer(LABELS_URL, {
      maxZoom: MAX_SATELLITE_ZOOM,
      maxNativeZoom: MAX_SATELLITE_ZOOM,
      attribution: '',
      opacity: 0.92,
      keepBuffer: 0,
      updateWhenIdle: true,
    });
    labels.on('loading', scheduleLabelsLoading);
    labels.on('tileload', () => {
      clearLabelsLoading();
      if (labelsState.current !== 'ready') {
        labelsState.current = 'ready';
        emitStatus();
      }
    });
    labels.on('tileerror', () => {
      clearLabelsLoading();
      if (labelsState.current !== 'ready') {
        labelsState.current = 'error';
        emitStatus();
      }
    });

    let contourLoadingTimer: ReturnType<typeof setTimeout> | null = null;
    const clearContourLoading = () => {
      if (!contourLoadingTimer) return;
      clearTimeout(contourLoadingTimer);
      contourLoadingTimer = null;
    };
    const contours = new ContourCanvasLayer({
      opacity: contourOpacityRef.current,
      onStatusChange: (status) => {
        if (status === 'loading') {
          if (contourLoadingTimer) return;
          contourLoadingTimer = setTimeout(() => {
            contourLoadingTimer = null;
            contourStateRef.current = 'loading';
            setContourState('loading');
            emitStatus();
          }, 350);
          return;
        }
        clearContourLoading();
        contourStateRef.current = status;
        setContourState(status);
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
      clearSatelliteLoading();
      clearLabelsLoading();
      clearContourLoading();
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
