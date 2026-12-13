export interface TrackPoint {
  lat: number;
  lng: number;
  ele: number | null;
  time: number | null;
}

export type TrackSegment = TrackPoint[];

export interface PathMeta {
  name: string;
  visible: boolean;
  locked: boolean;
  legId: string | null;
}

export interface ItineraryLeg {
  id: string;
  name: string;
}

export interface Track {
  segments: TrackSegment[];
  /** Colors parallel to segments; missing entries fall back to the layer color palette. */
  pathColors?: string[];
  /** Stable ids parallel to segments. Missing entries are backfilled by normalization. */
  pathIds?: string[];
  /** Metadata keyed by path id. */
  pathMeta?: Record<string, PathMeta>;
}

export type PoiType = 'camp' | 'water' | 'danger' | 'view' | 'marker';

export interface Poi {
  id: string;
  type: PoiType;
  name: string;
  desc: string;
  lat: number;
  lng: number;
  ele: number | null;
  time: number | null;
}

export type Correction = 'none' | 'gcj02' | 'bd09';

export interface LayerOrigin {
  kind: 'import' | 'manual' | 'duplicate';
  fileName?: string;
  importedAt?: number;
  correction: Correction;
}

export interface LayerGroup {
  id: string;
  name: string;
  collapsed: boolean;
  visible: boolean;
  locked: boolean;
  opacity: number;
}

export interface TrackLayer {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  track: Track;
  pois: Poi[];
  origin: LayerOrigin;
  groupId?: string | null;
  legs?: ItineraryLeg[];
}

export interface DocumentView {
  lat: number;
  lng: number;
  zoom: number;
}

export interface PlanDocument {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Present on documents migrated to the v2 model. */
  schemaVersion?: 2;
  layers: TrackLayer[];
  groups?: LayerGroup[];
  activeLayerId: string | null;
  view: DocumentView;
  panelCollapsed: boolean;
}

export type DrawTarget = 'new' | 'current';

/** A snapped continuation point on a track segment. */
export interface DrawAnchor {
  layerId: string;
  segment: number;
  end: 'start' | 'end';
}

export interface VertexRef {
  segment: number;
  index: number;
}

export interface Selection {
  layerId: string;
  vertices: VertexRef[];
}

/** A cut position between two neighbouring points, or exactly on a point when fraction is 0. */
export interface CutPoint {
  segment: number;
  index: number;
  fraction: number;
}

export interface TrackClipboard {
  segments: TrackSegment[];
  sourceLayerId: string;
  sourceLayerName: string;
}

export interface ImportedTrack {
  name: string;
  segments: TrackSegment[];
  /** Source element: trk, rte or KML line. */
  kind?: 'trk' | 'rte' | 'kml';
}

export interface PoiDraft {
  type: PoiType;
  name: string;
  desc: string;
  lat: number;
  lng: number;
  ele: number | null;
  time: number | null;
  sym?: string | null;
}

export interface ImportedFile {
  fileName: string;
  tracks: ImportedTrack[];
  waypoints: PoiDraft[];
  warnings: string[];
  skippedPoints: number;
}

export interface ImportOptions {
  identity: 'reference' | 'mine';
  splitPerTrk: boolean;
  correction: Correction;
  includeWaypoints: boolean;
}

export interface ExportOptions {
  includeWaypoints: boolean;
  includeElevation: boolean;
  includeTime: boolean;
  includeRoutes?: boolean;
  fileName: string;
}

export interface ExportTrack {
  name: string;
  segments: TrackSegment[];
  pois: Poi[];
}

export interface DependencyStatus {
  satellite: 'loading' | 'ready' | 'error';
  labels: 'loading' | 'ready' | 'error';
  contours: 'idle' | 'loading' | 'ready' | 'error';
}

export interface TrackStats {
  pointCount: number;
  distanceMeters: number;
  elevationGainMeters: number;
  elevationLossMeters: number;
  startTime: number | null;
  endTime: number | null;
  hasElevationData: boolean;
}

export interface LayerStats extends TrackStats {
  segmentCount: number;
}

export interface PaceSettings {
  speedKmh: number;
  ascentMetersPerHour: number;
  breakMinutes: number;
}

export interface AppSettings {
  satelliteEnabled: boolean;
  labelsEnabled: boolean;
  contoursEnabled: boolean;
  contourOpacity: number;
  view: { lat: number; lng: number; zoom: number };
  pace: PaceSettings;
}

export interface TimeEstimate {
  movingMinutes: number;
  totalMinutes: number;
}

export interface Bounds {
  north: number;
  south: number;
  east: number;
  west: number;
}
