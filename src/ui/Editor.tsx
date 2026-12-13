import { useEffect, useMemo, useRef, useState } from 'react';
import type L from 'leaflet';
import type {
  Correction,
  DependencyStatus,
  DrawAnchor,
  DrawTarget,
  ImportOptions,
  Poi,
  PoiDraft,
  TrackLayer,
  TrackPoint,
} from '../domain/types';
import {
  addGroup,
  addLayer,
  addLeg,
  addPoi,
  assignPathToLeg,
  effectiveLayerLocked,
  applyCorrectionToLayer,
  createLayer,
  duplicateLayer,
  layersFromImportedFile,
  layerBounds,
  nextColor,
  moveLayerToGroup,
  moveLeg,
  removeGroup,
  removeLayer,
  removeLeg,
  removePoi,
  reorderLayer,
  setGroupCollapsed,
  setGroupLocked,
  setGroupName,
  setGroupOpacity,
  setGroupVisible,
  setLayerColor,
  setLegName,
  setLayerLocked,
  setLayerName,
  setLayerOpacity,
  setLayerVisible,
  updateLayerTrack,
  updatePoi,
  LayerLockedError,
} from '../domain/document';
import {
  allPoints,
  applyDrawnPath,
  buildProfile,
  checkPaths,
  findPathGaps,
  mergeNearbyPaths,
  mergeCoincidentPaths,
  connectPathPair,
  mergePastedPath,
  movePathOrder,
  nextPathColor,
  PathLockedError,
  pathIsLocked,
  pathIsVisible,
  pathMetaAt,
  renamePath,
  setPathColor,
  setPathLocked,
  setPathVisible,
  assertPathEditable,
  type PathCheckResult,
  contiguousSelection,
  deleteSelection,
  emptyTrack,
  extractSegmentRange,
  insertPointAtFraction,
  layerStats,
  moveVertex,
  reverseTrack,
  selectionFromRange,
  splitTrack,
  subdivideLongSegments,
  simplifyTrack,
} from '../domain/track';
import { interpolatePoint, trackDistanceMeters } from '../domain/geo';
import { parseTrackFile } from '../io/gpx';
import { deleteTrashItem, trashLayer } from '../persistence/trash';
import { sampleElevation } from '../map/terrainSampler';
import { EditorMap, type ConnectRequest, type EditorTool } from '../map/EditorMap';
import { useEditorStore } from '../store/editorStore';
import { useSettingsStore } from '../store/settingsStore';
import { ImportDialog } from './ImportDialog';
import { PoiDialog } from './PoiDialog';
import { ExportDialog } from './ExportDialog';
import { VersionDialog } from './VersionDialog';
import { PlanSummary } from './PlanSummary';
import { PaceDialog } from './PaceDialog';
import { GapDialog } from './GapDialog';
import type { DocumentVersion } from '../persistence/versionPolicy';
import { LayerPanel } from './LayerPanel';
import { LayerDetails } from './LayerDetails';
import { ProfileChart } from './ProfileChart';
import { Toolbar } from './Toolbar';
import { StatusBar } from './StatusBar';
import { SettingsPanel } from './SettingsPanel';

interface EditorProps {
  saveState: 'saved' | 'saving' | 'failed' | 'idle';
  pendingFiles: File[] | null;
  onConsumeFiles: () => void;
  onBack: () => void;
  onSaveNow: () => void;
  onRestoreVersion: (version: DocumentVersion) => Promise<void>;
  onBackup: () => void;
  readOnly: boolean;
  onTakeover: () => void;
}

type PoiDialogState =
  | { mode: 'add'; lat: number; lng: number }
  | { mode: 'edit'; poi: Poi }
  | null;

export function Editor({
  saveState,
  pendingFiles,
  onConsumeFiles,
  onBack,
  onSaveNow,
  onRestoreVersion,
  onBackup,
  readOnly,
  onTakeover,
}: EditorProps) {
  const doc = useEditorStore((state) => state.doc);
  const selection = useEditorStore((state) => state.selection);
  const clipboard = useEditorStore((state) => state.clipboard);
  const undoStack = useEditorStore((state) => state.undoStack);
  const redoStack = useEditorStore((state) => state.redoStack);
  const commit = useEditorStore((state) => state.commit);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const setSelection = useEditorStore((state) => state.setSelection);
  const setClipboard = useEditorStore((state) => state.setClipboard);
  const updateView = useEditorStore((state) => state.updateView);
  const setActiveLayerId = useEditorStore((state) => state.setActiveLayerId);
  const settings = useSettingsStore();

  const [tool, setTool] = useState<EditorTool>('select');
  const [drawTarget, setDrawTarget] = useState<DrawTarget>('new');
  const [demSampling, setDemSampling] = useState(true);
  const [message, setMessage] = useState<string | null>(null);
  const [pickerFiles, setPickerFiles] = useState<File[] | null>(null);
  const [poiDialog, setPoiDialog] = useState<PoiDialogState>(null);
  const [exportLayerIds, setExportLayerIds] = useState<string[] | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [paceOpen, setPaceOpen] = useState(false);
  const [gapOpen, setGapOpen] = useState(false);
  const [connectPreset, setConnectPreset] = useState<{
    layerId: string;
    aPath: number;
    bPath: number;
    nonce: number;
  } | null>(null);
  const [simplifyOpen, setSimplifyOpen] = useState(false);
  const [simplifyTolerance, setSimplifyTolerance] = useState(5);
  const [subdivideOpen, setSubdivideOpen] = useState(false);
  const [subdivideSpacing, setSubdivideSpacing] = useState(50);
  const [pathCheck, setPathCheck] = useState<PathCheckResult | null>(null);
  const trashSpecsRef = useRef<Record<string, { layer: TrackLayer; index: number; groupId: string | null }>>({});
  const trashIdsRef = useRef<Record<string, string>>({});
  const trashPendingRef = useRef<Record<string, boolean>>({});
  const [map, setMap] = useState<L.Map | null>(null);
  const [status, setStatus] = useState<DependencyStatus>({ satellite: 'loading', labels: 'loading', contours: 'loading' });
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [narrow, setNarrow] = useState(false);
  const [nameDraft, setNameDraft] = useState(doc?.name ?? '');
  useEffect(() => {
    setNameDraft(doc?.name ?? '');
  }, [doc?.id, doc?.name]);

  if (!doc) return null;
  const active = doc.layers.find((layer) => layer.id === doc.activeLayerId) ?? null;
  const stats = active ? layerStats(active) : null;
  const profile = active ? buildProfile(active.track) : [];
  const range = contiguousSelection(active?.track ?? { segments: [] }, selection);
  const simplifyPreview = useMemo(() => {
    if (!active) return null;
    const simplified = simplifyTrack(active.track, simplifyTolerance);
    return {
      points: allPoints(simplified).length,
      segments: simplified.segments.length,
      distance: trackDistanceMeters(simplified.segments),
    };
  }, [active, simplifyTolerance]);

  const subdividePreview = useMemo(() => {
    if (!active) return null;
    const result = subdivideLongSegments(active.track, subdivideSpacing);
    return { inserted: result.inserted, points: allPoints(result.track).length };
  }, [active, subdivideSpacing]);

  useEffect(() => {
    setNameDraft(doc?.name ?? '');
  }, [doc?.id, doc?.name]);

  useEffect(() => {
    setPathCheck(null);
  }, [active?.id, active?.track]);

  useEffect(() => {
    if (!doc) return;
    void (async () => {
      for (const [layerId, spec] of Object.entries(trashSpecsRef.current)) {
        const exists = doc.layers.some((layer) => layer.id === layerId);
        const trashId = trashIdsRef.current[layerId];
        if (exists && trashId) {
          await deleteTrashItem(trashId);
          delete trashIdsRef.current[layerId];
        } else if (!exists && !trashId && !trashPendingRef.current[layerId]) {
          trashPendingRef.current[layerId] = true;
          try {
            const item = await trashLayer(doc.id, spec.layer, spec.index, spec.groupId);
            trashIdsRef.current[layerId] = item.id;
          } finally {
            trashPendingRef.current[layerId] = false;
          }
        }
      }
    })();
  }, [doc]);

  useEffect(() => {
    const check = () => setNarrow(window.innerWidth < 1024);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const notify = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage((current) => (current === text ? null : current)), 2600);
  };

  const guard = (action: () => void) => {
    try {
      action();
    } catch (error) {
      if (error instanceof LayerLockedError) notify('该图层已锁定，解锁后才能编辑');
      else if (error instanceof PathLockedError) notify('该路径已锁定，解锁后才能编辑');
      else notify(error instanceof Error ? error.message : '操作失败');
    }
  };

  const assertPathsEditable = (track: TrackLayer['track'], segments?: number[]) => {
    const indices = segments ?? track.segments.map((_, index) => index);
    for (const index of indices) assertPathEditable(track, index);
  };

  const assertLayerEditable = (layer: TrackLayer) => {
    if (effectiveLayerLocked(doc, layer)) throw new LayerLockedError(layer.id);
  };

  const zoomToLayer = (layerId: string) => {
    const layer = doc.layers.find((item) => item.id === layerId);
    if (!layer || !map) return;
    const bounds = layerBounds(layer);
    if (!bounds) {
      notify('该图层没有可定位的轨迹或标注点');
      return;
    }
    map.fitBounds(
      [
        [bounds.south, bounds.west],
        [bounds.north, bounds.east],
      ],
      { padding: [40, 40] },
    );
  };

  const locatePoi = (poi: Poi) => {
    map?.panTo([poi.lat, poi.lng]);
  };

  const handleDrawComplete = async (
    rawPoints: TrackPoint[],
    anchor: DrawAnchor | null,
    endAnchor: DrawAnchor | null,
  ) => {
    if (drawTarget === 'current' && active) {
      if (effectiveLayerLocked(doc, active)) {
        notify('活动图层或所在组已锁定，解锁后才能绘制');
        return;
      }
      for (const candidate of [anchor, endAnchor]) {
        if (!candidate) continue;
        const layer = doc.layers.find((item) => item.id === candidate.layerId);
        if (layer && pathIsLocked(layer.track, candidate.segment)) {
          notify('目标路径已锁定，解锁后才能续画或合并');
          return;
        }
      }
    }
    let points = rawPoints;
    if (demSampling) {
      const zoom = map?.getZoom() ?? 15;
      const elevations = await Promise.all(points.map((point) => sampleElevation(point.lat, point.lng, zoom)));
      points = points.map((point, index) => ({ ...point, ele: elevations[index] }));
      if (elevations.every((ele) => ele === null)) notify('无法从 DEM 获取海拔，已保留空海拔');
    }
    if (drawTarget === 'new' || !active) {
      const now = new Date();
      const name = `新轨迹 ${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
      const layer = createLayer({
        name,
        track: { segments: [points] },
        color: nextColor(doc.layers),
      });
      commit((current) => addLayer(current, layer));
      notify('已创建新轨迹图层');
      return;
    }

    const targetLayerId = anchor?.layerId ?? active.id;
    const targetLayer = doc.layers.find((layer) => layer.id === targetLayerId) ?? active;
    let merges = 0;
    let closed = false;
    guard(() => {
      commit((current) =>
        updateLayerTrack(current, targetLayerId, (track) => {
          const result = applyDrawnPath(
            track,
            points,
            anchor,
            endAnchor,
            nextPathColor(track, targetLayer.color),
          );
          merges = result.merges;
          closed = result.closed;
          return result.track;
        }),
      );
      const action = anchor
        ? `已从「${targetLayer.name}」路径 ${anchor.segment + 1} ${anchor.end === 'start' ? '头部' : '尾部'}续画`
        : `已在「${targetLayer.name}」新起一条路径`;
      const mergeText = merges > 0 ? `，合并了 ${merges} 处相接路径` : '';
      const closeText = closed ? '，路径已闭合' : '';
      notify(`${action}${mergeText}${closeText}`);
    });
  };

  const handleConnect = async (request: ConnectRequest) => {
    const layer = doc.layers.find((item) => item.id === request.layerId);
    if (!layer) return;
    if (effectiveLayerLocked(doc, layer)) {
      notify('图层或所在组已锁定，解锁后才能连接');
      return;
    }
    if (
      pathIsLocked(layer.track, request.aPath) ||
      (request.bPath !== request.aPath && pathIsLocked(layer.track, request.bPath))
    ) {
      notify('目标路径已锁定，解锁后才能连接');
      return;
    }
    if (request.distanceMeters > 5000) {
      notify('端点距离超过 5 km，不能直线连接；请改用手绘');
      return;
    }

    let connector: TrackPoint[] = [];
    if (demSampling && request.distanceMeters > 1) {
      const steps = Math.max(1, Math.ceil(request.distanceMeters / 50));
      const drafts = Array.from({ length: steps - 1 }, (_, index) => {
        const fraction = (index + 1) / steps;
        return interpolatePoint(request.from, request.to, fraction);
      });
      const zoom = map?.getZoom() ?? 15;
      const elevations = await Promise.all(
        drafts.map((point) => sampleElevation(point.lat, point.lng, zoom)),
      );
      connector = drafts.map((point, index) => ({ ...point, ele: elevations[index], time: null }));
      if (elevations.every((ele) => ele === null)) {
        notify('无法从 DEM 获取海拔，连接线将保留空海拔');
      }
    }

    guard(() => {
      commit((current) =>
        updateLayerTrack(current, layer.id, (track) =>
          connectPathPair(track, request, connector).track,
        ),
      );
      notify(
        request.aPath === request.bPath
          ? '已闭合成环'
          : `已连接两条路径（${Math.round(request.distanceMeters)} m）`,
      );
    });
  };

  const setActiveLayerView = (layerId: string) => {
    setActiveLayerId(layerId);
  };

  const checkActivePaths = () => {
    if (!active) return;
    const result = checkPaths(active.track);
    setPathCheck(result);
    if (result.pathCount === 1 && result.orphanPointCount === 0) {
      notify('路径检查通过：图层内只有一条路径');
      return;
    }
    notify(
      `路径检查：${result.pathCount} 条路径，${result.orphanPointCount} 个游离点${
        result.overlapCount > 0 ? `，${result.overlapCount} 处重合路径` : ''
      }${
        result.gapCount > 0 ? `，${result.gapCount} 处相近端点（最大 ${Math.round(result.maxGapMeters)} m）` : ''
      }${result.forkCount > 0 ? `，${result.forkCount} 条分叉路径` : ''}`,
    );
  };


  const prepareLayerTrash = (layerIds: string[]) => {
    for (const layerId of layerIds) {
      const index = doc.layers.findIndex((layer) => layer.id === layerId);
      const layer = doc.layers[index];
      if (!layer) continue;
      trashSpecsRef.current[layerId] = { layer, index, groupId: layer.groupId ?? null };
    }
  };

  const deleteSelected = () => {
    if (!selection) return;
    guard(() => {
      const layer = doc.layers.find((item) => item.id === selection.layerId);
      if (layer) {
        assertLayerEditable(layer);
        assertPathsEditable(
          layer.track,
          [...new Set(selection.vertices.map((vertex) => vertex.segment))],
        );
      }
      commit((current) =>
        updateLayerTrack(current, selection.layerId, (track) => deleteSelection(track, selection.vertices)),
      );
      notify('已删除选中区间');
    });
  };

  const copySelection = () => {
    if (!selection || !active) return;
    const contiguous = contiguousSelection(active.track, selection);
    if (!contiguous) {
      notify('复制需要同一条路径内的连续选区');
      return;
    }
    const segment = active.track.segments[contiguous.segment];
    const extracted = extractSegmentRange(
      segment,
      { segment: contiguous.segment, index: contiguous.start, fraction: 0 },
      { segment: contiguous.segment, index: contiguous.end, fraction: 0 },
    );
    setClipboard({ segments: [extracted], sourceLayerId: active.id, sourceLayerName: active.name });
    notify(`已复制 ${extracted.length} 个点`);
  };

  const paste = () => {
    if (!clipboard) return;
    const clipboardPoints = clipboard.segments.reduce((total, segment) => total + segment.length, 0);
    const targetLayer = active && !effectiveLayerLocked(doc, active) ? active : null;
    if (!targetLayer) {
      if (active && effectiveLayerLocked(doc, active)) {
        notify('活动图层或所在组已锁定，无法粘贴');
        return;
      }
      const merged = mergeCoincidentPaths({
        segments: clipboard.segments.map((segment) => segment.map((point) => ({ ...point }))),
      });
      const layer = createLayer({
        name: `${clipboard.sourceLayerName} 片段`,
        track: merged.track,
        color: nextColor(doc.layers),
      });
      commit((current) => addLayer(current, layer));
      notify(
        merged.merges > 0
          ? `已粘贴为新图层，并合并 ${merged.merges} 处相接路径`
          : '已粘贴为新图层',
      );
      return;
    }

    let merges = 0;
    guard(() => {
      commit((current) =>
        updateLayerTrack(current, targetLayer.id, (track) => {
          let next = track;
          for (const segment of clipboard.segments) {
            const result = mergePastedPath(next, segment, nextPathColor(next, targetLayer.color));
            next = result.track;
            merges += result.merges;
          }
          return next;
        }),
      );
      notify(
        merges > 0
          ? `已粘贴为新路径，并合并 ${merges} 处端点相接的路径`
          : `已粘贴为新路径（${clipboardPoints} 个点，未与现有路径合并）`,
      );
    });
  };

  const splitSelected = () => {
    if (!active || !range) return;
    const sourceSegment = active.track.segments[range.segment];
    if (!sourceSegment) return;
    if (range.start <= 0 || range.start >= sourceSegment.length - 1) {
      notify('不能在路径端点分割，请选择一个内部点');
      return;
    }
    guard(() => {
      assertLayerEditable(active);
      assertPathEditable(active.track, range.segment);
      const { first, second } = splitTrack(active.track, { segment: range.segment, index: range.start });
      if (second.segments.length === 0) {
        notify('选区位置无法分割');
        return;
      }
      const baseName = pathMetaAt(active.track, range.segment)?.name ?? `路径 ${range.segment + 1}`;
      const nextFirst = renamePath(first, range.segment, `${baseName} A`);
      const nextSecond = renamePath(second, 0, `${baseName} B`);
      const layer = createLayer({
        name: `${active.name} 2`,
        track: nextSecond,
        color: nextColor(doc.layers),
      });
      commit((current) => addLayer(updateLayerTrack(current, active.id, () => nextFirst), layer));
      notify(`已分割为「${baseName} A」与「${baseName} B」两个路径图层`);
    });
  };

  const simplify = () => {
    if (!active) return;
    guard(() => {
      assertLayerEditable(active);
      assertPathsEditable(active.track);
      commit((current) => updateLayerTrack(current, active.id, (track) => simplifyTrack(track, simplifyTolerance)));
      setSimplifyOpen(false);
      notify('已简化轨迹');
    });
  };

  const subdivide = () => {
    if (!active) return;
    guard(() => {
      assertLayerEditable(active);
      assertPathsEditable(active.track);
      let inserted = 0;
      commit((current) =>
        updateLayerTrack(current, active.id, (track) => {
          const result = subdivideLongSegments(track, subdivideSpacing);
          inserted = result.inserted;
          return result.track;
        }),
      );
      setSubdivideOpen(false);
      notify(inserted > 0 ? `已细分长线段：新增 ${inserted} 个轨迹点` : '没有超过间距的线段，未做改动');
    });
  };

  const correct = (correction: Correction) => {
    if (!active || correction === 'none') return;
    guard(() => {
      assertLayerEditable(active);
      assertPathsEditable(active.track);
      commit((current) => applyCorrectionToLayer(current, active.id, correction));
      notify('已完成坐标纠偏');
    });
  };

  const importItems = (items: Array<{ fileName: string; text: string; options: ImportOptions }>) => {
    const layers: TrackLayer[] = [];
    const warnings: string[] = [];
    let baseCount = doc.layers.length;
    for (const item of items) {
      try {
        const file = parseTrackFile(item.fileName, item.text);
        const mapped = layersFromImportedFile(file, item.options, baseCount);
        layers.push(...mapped.layers);
        warnings.push(...mapped.warnings);
        baseCount += mapped.layers.length;
      } catch (error) {
        warnings.push(`${item.fileName}：${error instanceof Error ? error.message : '解析失败'}`);
      }
    }
    if (layers.length === 0) {
      notify(warnings[0] ?? '没有导入任何图层');
      setPickerFiles(null);
      onConsumeFiles();
      return;
    }
    commit((current) => layers.reduce((next, layer) => addLayer(next, layer), current));
    setPickerFiles(null);
    onConsumeFiles();
    const first = layers[0];
    if (first) {
      const bounds = layerBounds(first);
      if (bounds && map) {
        map.fitBounds([
          [bounds.south, bounds.west],
          [bounds.north, bounds.east],
        ], { padding: [40, 40] });
      }
    }
    notify(warnings.length > 0 ? `已导入 ${layers.length} 个图层；${warnings.join('；')}` : `已导入 ${layers.length} 个图层`);
  };



  const selectAll = () => {
    if (!active) return;
    setSelection({
      layerId: active.id,
      vertices: active.track.segments.flatMap((segment, segmentIndex) =>
        pathIsVisible(active.track, segmentIndex)
          ? segment.map((_, index) => ({ segment: segmentIndex, index }))
          : [],
      ),
    });
  };

  const actionsRef = useRef({
    undo,
    redo,
    deleteSelected,
    copySelection,
    paste,
    setTool,
    onSaveNow,
    clearSelection: () => setSelection(null),
  });
  actionsRef.current = {
    undo,
    redo,
    deleteSelected,
    copySelection,
    paste,
    setTool,
    onSaveNow,
    clearSelection: () => setSelection(null),
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (useEditorStore.getState().readOnly) {
        if (event.key === 'Escape') actionsRef.current.clearSelection();
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault();
        actionsRef.current.onSaveNow();
        return;
      }
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) actionsRef.current.redo();
        else actionsRef.current.undo();
        return;
      }
      if (mod && event.key.toLowerCase() === 'c') {
        event.preventDefault();
        actionsRef.current.copySelection();
        return;
      }
      if (mod && event.key.toLowerCase() === 'v') {
        event.preventDefault();
        actionsRef.current.paste();
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        actionsRef.current.deleteSelected();
        return;
      }
      if (event.key === 'Escape') {
        actionsRef.current.clearSelection();
      }
      if (!mod && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'v') actionsRef.current.setTool('select');
        if (key === 'i') actionsRef.current.setTool('insert');
        if (key === 'c') actionsRef.current.setTool('connect');
        if (key === 'd') actionsRef.current.setTool('draw');
        if (key === 'f') actionsRef.current.setTool('freehand');
        if (key === 'p') actionsRef.current.setTool('poi');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const pathLockedCount = active
    ? active.track.segments.reduce(
        (total, _, index) => total + (pathIsLocked(active.track, index) ? 1 : 0),
        0,
      )
    : 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-950 text-slate-100">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-slate-800 bg-slate-900/80 px-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200"
        >
          ← 文档列表
        </button>
        <span className="h-5 w-px bg-slate-700" />
        <input
          value={nameDraft}
          disabled={readOnly}
          onChange={(event) => setNameDraft(event.target.value)}
          onBlur={() => {
            const trimmed = nameDraft.trim();
            if (trimmed && trimmed !== doc.name) {
              commit((current) => ({ ...current, name: trimmed, updatedAt: Date.now() }));
            } else {
              setNameDraft(doc.name);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              setNameDraft(doc.name);
              event.currentTarget.blur();
            }
          }}
          className="w-56 rounded border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-slate-100 outline-none hover:border-slate-700 focus:border-emerald-500"
        />
        <button
          type="button"
          title="撤销 (Ctrl/Cmd+Z)"
          disabled={readOnly || undoStack.length === 0}
          onClick={undo}
          className="rounded px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-30"
        >
          ↶
        </button>
        <button
          type="button"
          title="重做 (Ctrl/Cmd+Shift+Z)"
          disabled={readOnly || redoStack.length === 0}
          onClick={redo}
          className="rounded px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-30"
        >
          ↷
        </button>
        <span className="ml-auto text-[11px] text-slate-500">Ctrl/Cmd+S 立即保存</span>
        <button
          type="button"
          data-testid="editor-history"
          title="查看自动与手动历史版本，可恢复或导出"
          onClick={() => setVersionsOpen(true)}
          className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
        >
          版本
        </button>
        <button
          type="button"
          data-testid="editor-backup"
          title="导出整个文档备份（.tgstudio，含全部图层与标注点）"
          onClick={onBackup}
          className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
        >
          备份
        </button>
        <button
          type="button"
          onClick={onSaveNow}
          disabled={readOnly}
          className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
        >
          保存
        </button>
        <button
          type="button"
          disabled={!active}
          onClick={() => active && setExportLayerIds([active.id])}
          className="rounded bg-emerald-500 px-3 py-1 text-[11px] font-semibold text-slate-950 disabled:opacity-40"
        >
          导出
        </button>
      </header>

      {narrow ? (
        <div className="border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
          窗口较窄：建议使用 1024px 以上宽度进行精细编辑。
        </div>
      ) : null}
      {saveState === 'failed' ? (
        <div className="border-b border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs text-rose-200">
          保存失败：浏览器存储可能已满或被禁用。请先导出一个备份，再刷新页面重试。
        </div>
      ) : null}
      {readOnly ? (
        <div
          className="flex flex-wrap items-center gap-3 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-200"
          data-testid="readonly-banner"
        >
          <span>该文档已在另一个标签页打开，当前为只读；可以查看、剖面与导出。</span>
          <button
            type="button"
            data-testid="takeover-editing"
            onClick={onTakeover}
            className="rounded bg-amber-500 px-2 py-1 text-[11px] font-semibold text-slate-950 hover:bg-amber-400"
          >
            接管编辑
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-72 shrink-0 flex-col border-r border-slate-800 bg-slate-900/50">
          <div className="border-b border-slate-800 p-2">
            <SettingsPanel
              satelliteEnabled={settings.satelliteEnabled}
              labelsEnabled={settings.labelsEnabled}
              contoursEnabled={settings.contoursEnabled}
              contourOpacity={settings.contourOpacity}
              status={status}
              onChange={settings.update}
            />
          </div>
          <LayerPanel
            doc={doc}
            pace={settings.pace}
            onSelect={(layerId) => setActiveLayerView(layerId)}
            onToggleVisible={(layerId) => {
              const layer = doc.layers.find((item) => item.id === layerId);
              if (layer) commit((current) => setLayerVisible(current, layerId, !layer.visible));
            }}
            onToggleLocked={(layerId) => {
              const layer = doc.layers.find((item) => item.id === layerId);
              if (layer) commit((current) => setLayerLocked(current, layerId, !layer.locked));
            }}
            onOpacity={(layerId, opacity) => commit((current) => setLayerOpacity(current, layerId, opacity))}
            onRename={(layerId, name) => commit((current) => setLayerName(current, layerId, name))}
            onColor={(layerId, color) => commit((current) => setLayerColor(current, layerId, color))}
            onDuplicate={(layerId) => commit((current) => duplicateLayer(current, layerId))}
            onDelete={(layerId) => {
              const layer = doc.layers.find((item) => item.id === layerId);
              if (layer && window.confirm(`将图层「${layer.name}」移入回收站？轨迹与标注点会一并移入。`)) {
                prepareLayerTrash([layerId]);
                commit((current) => removeLayer(current, layerId));
              }
            }}
            onZoom={zoomToLayer}
            onExport={(layerId) => setExportLayerIds([layerId])}
            onReorder={(layerId, index) => commit((current) => reorderLayer(current, layerId, index))}
            onNewLayer={() => {
              const layer = createLayer({ name: `图层 ${doc.layers.length + 1}`, color: nextColor(doc.layers) });
              commit((current) => addLayer(current, layer));
            }}
            onImport={() => document.getElementById('editor-import-input')?.click()}
            onCreateGroup={() => commit((current) => addGroup(current))}
            onGroupRename={(groupId, name) => commit((current) => setGroupName(current, groupId, name))}
            onGroupCollapsed={(groupId, collapsed) =>
              commit((current) => setGroupCollapsed(current, groupId, collapsed))
            }
            onGroupVisible={(groupId, visible) =>
              commit((current) => setGroupVisible(current, groupId, visible))
            }
            onGroupLocked={(groupId, locked) =>
              commit((current) => setGroupLocked(current, groupId, locked))
            }
            onGroupOpacity={(groupId, opacity) =>
              commit((current) => setGroupOpacity(current, groupId, opacity))
            }
            onGroupDelete={(groupId, deleteLayers) => {
              if (deleteLayers) {
                const layerIds = doc.layers
                  .filter((layer) => layer.groupId === groupId)
                  .map((layer) => layer.id);
                prepareLayerTrash(layerIds);
              }
              commit((current) => removeGroup(current, groupId, deleteLayers));
            }}
            onMoveLayerToGroup={(layerId, groupId) =>
              commit((current) => moveLayerToGroup(current, layerId, groupId))
            }
            onBatchVisible={(layerIds, visible) =>
              commit((current) =>
                layerIds.reduce((next, layerId) => setLayerVisible(next, layerId, visible), current),
              )
            }
            onBatchLocked={(layerIds, locked) =>
              commit((current) =>
                layerIds.reduce((next, layerId) => setLayerLocked(next, layerId, locked), current),
              )
            }
            onBatchDelete={(layerIds) => {
              if (layerIds.length === 0) return;
              if (!window.confirm(`将选中的 ${layerIds.length} 个图层移入回收站？`)) return;
              prepareLayerTrash(layerIds);
              commit((current) =>
                layerIds.reduce((next, layerId) => removeLayer(next, layerId), current),
              );
            }}
            onBatchMoveToGroup={(layerIds, groupId) =>
              commit((current) =>
                layerIds.reduce(
                  (next, layerId) => moveLayerToGroup(next, layerId, groupId),
                  current,
                ),
              )
            }
          />
          <div className="border-t border-slate-800 p-2">
            <ProfileChart
              profile={profile}
              selection={selection}
              onBrush={(segment, start, end) => {
                if (!active) return;
                setSelection(selectionFromRange(active.id, segment, start, end));
              }}
              onLocate={(lat, lng) => map?.panTo([lat, lng])}
              onDeleteSelection={deleteSelected}
            />
          </div>
        </aside>

        <main className="relative isolate min-h-0 min-w-0 flex-1">
          <EditorMap
            doc={doc}
            settings={settings}
            tool={tool}
            drawTarget={drawTarget}
            selection={selection}
            onViewChange={(view) => updateView(view)}
            onPointerMove={setCoords}
            onStatusChange={setStatus}
            onSelect={setSelection}
            onDrawComplete={(points, anchor, endAnchor) => void handleDrawComplete(points, anchor, endAnchor)}
            onAddPoi={(lat, lng) => {
              if (!active) {
                notify('请先选择一个活动图层');
                return;
              }
              if (effectiveLayerLocked(doc, active)) {
                notify('活动图层或所在组已锁定，解锁后才能添加标注点');
                return;
              }
              setPoiDialog({ mode: 'add', lat, lng });
            }}
            onEditPoi={(layerId, poiId) => {
              const layer = doc.layers.find((item) => item.id === layerId);
              const poi = layer?.pois.find((item) => item.id === poiId);
              if (!poi || !layer) return;
              if (effectiveLayerLocked(doc, layer)) {
                notify('该图层或所在组已锁定，解锁后才能编辑标注点');
                return;
              }
              setPoiDialog({ mode: 'edit', poi });
            }}
            onMoveVertex={(layerId, vertex, lat, lng) => {
              guard(() => {
                const layer = doc.layers.find((item) => item.id === layerId);
                if (layer) {
                  assertLayerEditable(layer);
                  assertPathEditable(layer.track, vertex.segment);
                }
                commit((current) =>
                  updateLayerTrack(current, layerId, (track) => moveVertex(track, vertex, lat, lng)),
                );
              });
            }}
            onMovePoi={(layerId, poiId, lat, lng) => {
              guard(() => commit((current) => updatePoi(current, layerId, poiId, { lat, lng })));
            }}
            onConnect={(request) => void handleConnect(request)}
            connectPreset={connectPreset}
            onInsertVertexAt={(layerId, segment, index, fraction) => {
              guard(() => {
                const layer = doc.layers.find((item) => item.id === layerId);
                if (layer) {
                  assertLayerEditable(layer);
                  assertPathEditable(layer.track, segment);
                }
                commit((current) =>
                  updateLayerTrack(current, layerId, (track) => {
                    const inserted = insertPointAtFraction(track, segment, index, fraction);
                    return inserted ?? track;
                  }),
                );
              });
            }}
            onStatusMessage={(text) => (text ? notify(text) : null)}
            onMapReady={setMap}
          />
          <div className="pointer-events-none absolute left-3 top-3 z-[500] max-w-[calc(100%-1.5rem)]">
            <div className="pointer-events-auto">
              <Toolbar
                readOnly={readOnly}
                tool={tool}
                drawTarget={drawTarget}
                demSampling={demSampling}
                hasSelection={Boolean(selection)}
                canPaste={Boolean(clipboard)}
                onTool={setTool}
                onDrawTarget={setDrawTarget}
                onDemSampling={setDemSampling}
                onDelete={deleteSelected}
                onCopy={copySelection}
                onPaste={paste}
              />
            </div>
          </div>
        </main>

        <aside className="w-72 shrink-0 overflow-y-auto border-l border-slate-800 bg-slate-900/50 p-3 scrollbar-thin">
          <div className="mb-3">
            <PlanSummary doc={doc} pace={settings.pace} onOpenPace={() => setPaceOpen(true)} />
          </div>
          <LayerDetails
            layer={active}
            stats={stats}
            selection={selection}
            canSplit={Boolean(range && active && !pathIsLocked(active.track, range.segment))}
            effectiveLocked={active ? effectiveLayerLocked(doc, active) : false}
            groupLocked={Boolean(
              active?.groupId &&
                doc.groups?.find((group) => group.id === active.groupId)?.locked,
            )}
            pathLockedCount={pathLockedCount}
            pace={settings.pace}
            onFindGaps={() => setGapOpen(true)}
            onPathSelect={(index) => {
              if (!active) return;
              const segment = active.track.segments[index];
              if (!segment) return;
              setSelection({
                layerId: active.id,
                vertices: segment.map((_, pointIndex) => ({ segment: index, index: pointIndex })),
              });
            }}
            onPathRename={(index, name) => {
              if (!active) return;
              guard(() => commit((current) => updateLayerTrack(current, active.id, (track) => renamePath(track, index, name))));
            }}
            onPathVisible={(index, visible) => {
              if (!active) return;
              guard(() => commit((current) => updateLayerTrack(current, active.id, (track) => setPathVisible(track, index, visible))));
            }}
            onPathLocked={(index, locked) => {
              if (!active) return;
              guard(() => commit((current) => updateLayerTrack(current, active.id, (track) => setPathLocked(track, index, locked))));
            }}
            onPathMove={(index, delta) => {
              if (!active) return;
              const target = index + delta;
              if (target < 0 || target >= active.track.segments.length) return;
              guard(() => commit((current) => updateLayerTrack(current, active.id, (track) => movePathOrder(track, index, target))));
            }}
            onPathLeg={(index, legId) => {
              if (!active) return;
              guard(() => commit((current) => assignPathToLeg(current, active.id, index, legId)));
            }}
            onCreateLeg={() => {
              if (!active) return;
              guard(() => commit((current) => addLeg(current, active.id)));
            }}
            onLegRename={(legId, name) => {
              if (!active) return;
              guard(() => commit((current) => setLegName(current, active.id, legId, name)));
            }}
            onLegMove={(legId, delta) => {
              if (!active) return;
              const legs = active.legs ?? [];
              const from = legs.findIndex((leg) => leg.id === legId);
              const target = from + delta;
              if (from < 0 || target < 0 || target >= legs.length) return;
              guard(() => commit((current) => moveLeg(current, active.id, legId, target)));
            }}
            onLegDelete={(legId) => {
              if (!active) return;
              const leg = (active.legs ?? []).find((item) => item.id === legId);
              if (!leg) return;
              if (!window.confirm(`删除行程段「${leg.name}」？其中的路径会变为未分配。`)) return;
              guard(() => commit((current) => removeLeg(current, active.id, legId)));
            }}
            onSplit={splitSelected}
            onSelectAll={selectAll}
            onReverse={() => {
              if (!active) return;
              guard(() => {
                assertLayerEditable(active);
                assertPathsEditable(active.track);
                commit((current) => updateLayerTrack(current, active.id, (track) => reverseTrack(track)));
              });
            }}
            onSimplify={() => setSimplifyOpen(true)}
            onSubdivide={() => setSubdivideOpen(true)}
            onCheckPaths={checkActivePaths}
            pathCheck={pathCheck}
            onPathColor={(index, color) => {
              if (!active) return;
              guard(() => commit((current) => updateLayerTrack(current, active.id, (track) => setPathColor(track, index, color, active.color))));
            }}
            onJoin={() => {
              if (!active) return;
              if (effectiveLayerLocked(doc, active)) {
                notify('图层或所在组已锁定，请先解锁后再合并');
                return;
              }
              if (pathLockedCount > 0) {
                notify('图层中存在锁定路径，请先解锁后再合并');
                return;
              }
              const merged = mergeCoincidentPaths(active.track);
              if (merged.merges > 0) {
                guard(() => {
                  commit((current) => updateLayerTrack(current, active.id, () => merged.track));
                  notify(`已合并 ${merged.merges} 处端点重合的路径`);
                });
                return;
              }
              const gaps = findPathGaps(active.track, 50);
              if (gaps.length === 0) {
                notify('没有端点相接或相近的路径');
                return;
              }
              const maxGap = Math.round(Math.max(...gaps.map((gap) => gap.distanceMeters)));
              if (
                !window.confirm(
                  `检测到 ${gaps.length} 处相近端点（最大 ${maxGap} m）。合并会用直线连接这些端点，是否继续？`,
                )
              ) {
                return;
              }
              const nearby = mergeNearbyPaths(active.track, 50);
              guard(() => {
                commit((current) => updateLayerTrack(current, active.id, () => nearby.track));
                notify(`已合并 ${nearby.merges} 处相近端点（最大 ${maxGap} m）`);
              });
            }}
            onClear={() => {
              if (!active) return;
              if (effectiveLayerLocked(doc, active)) {
                notify('图层或所在组已锁定，请先解锁后再清空');
                return;
              }
              if (pathLockedCount > 0) {
                notify('图层中存在锁定路径，请先解锁后再清空');
                return;
              }
              if (!window.confirm(`清空图层「${active.name}」的轨迹？标注点会保留。`)) return;
              guard(() => commit((current) => updateLayerTrack(current, active.id, () => emptyTrack())));
            }}
            onExport={() => active && setExportLayerIds([active.id])}
            onZoom={() => active && zoomToLayer(active.id)}
            onCorrect={correct}
            onEditPoi={(poi) => setPoiDialog({ mode: 'edit', poi })}
            onDeletePoi={(poi) => {
              if (!active) return;
              if (!window.confirm(`删除标注点「${poi.name}」？`)) return;
              guard(() => commit((current) => removePoi(current, active.id, poi.id)));
            }}
            onLocatePoi={locatePoi}
          />
        </aside>
      </div>

      <StatusBar coords={coords} zoom={map?.getZoom() ?? doc.view.zoom} status={status} saveState={saveState} message={message} />

      <input
        id="editor-import-input"
        type="file"
        multiple
        accept=".gpx,.kml,application/gpx+xml,application/vnd.google-earth.kml+xml"
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          if (files.length > 0) setPickerFiles(files);
          event.target.value = '';
        }}
      />

      {simplifyOpen && active ? (
        <div className="fixed inset-0 z-[1000] grid place-items-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-4">
            <h2 className="text-sm font-semibold text-slate-100">简化轨迹</h2>
            <p className="mt-1 text-[11px] text-slate-500">Douglas-Peucker，容差越大点数越少。</p>
            <input
              type="range"
              min={1}
              max={50}
              value={simplifyTolerance}
              onChange={(event) => setSimplifyTolerance(Number(event.target.value))}
              className="mt-3 w-full accent-emerald-500"
            />
            <p className="mt-1 text-xs text-slate-300">
              容差 {simplifyTolerance} m → {simplifyPreview?.points ?? 0} 点 / {simplifyPreview?.segments ?? 0} 条路径（当前 {stats?.pointCount ?? 0} 点）
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              距离 {((stats?.distanceMeters ?? 0) / 1000).toFixed(2)} km → {((simplifyPreview?.distance ?? 0) / 1000).toFixed(2)} km
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300" onClick={() => setSimplifyOpen(false)}>
                取消
              </button>
              <button type="button" className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950" onClick={simplify}>
                应用
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {subdivideOpen && active ? (
        <div className="fixed inset-0 z-[1000] grid place-items-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-4" data-testid="subdivide-dialog">
            <h2 className="text-sm font-semibold text-slate-100">细分长线段</h2>
            <p className="mt-1 text-[11px] text-slate-500">
              把相邻轨迹点间距超过最大间距的线段等分，插入的点按海拔与时间线性插值；用于把稀疏路径变细后再拖动调整。
            </p>
            <input
              type="range"
              min={10}
              max={200}
              step={10}
              value={subdivideSpacing}
              aria-label="最大间距"
              onChange={(event) => setSubdivideSpacing(Number(event.target.value))}
              className="mt-3 w-full accent-emerald-500"
            />
            <p className="mt-1 text-xs text-slate-300">
              最大间距 {subdivideSpacing} m → 新增 {subdividePreview?.inserted ?? 0} 点（{stats?.pointCount ?? 0} 点 →{' '}
              {subdividePreview?.points ?? 0} 点）
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
                onClick={() => setSubdivideOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                data-testid="subdivide-confirm"
                disabled={(subdividePreview?.inserted ?? 0) === 0}
                className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
                onClick={subdivide}
              >
                应用
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {exportLayerIds ? (
        <ExportDialog doc={doc} initialLayerIds={exportLayerIds} onClose={() => setExportLayerIds(null)} />
      ) : null}
      {gapOpen && active ? (
        <GapDialog
          layer={active}
          onClose={() => setGapOpen(false)}
          onPreview={(gap) => {
            setGapOpen(false);
            setTool('connect');
            setConnectPreset({
              layerId: active.id,
              aPath: gap.fromPath,
              bPath: gap.toPath,
              nonce: Date.now(),
            });
          }}
        />
      ) : null}
      {paceOpen ? (
        <PaceDialog
          pace={settings.pace}
          onClose={() => setPaceOpen(false)}
          onSave={(pace) => {
            settings.update({ pace });
            setPaceOpen(false);
          }}
        />
      ) : null}
      {versionsOpen ? (
        <VersionDialog
          doc={doc}
          onClose={() => setVersionsOpen(false)}
          onRestore={async (version) => {
            await onRestoreVersion(version);
          }}
        />
      ) : null}

      {pickerFiles || pendingFiles ? (
        <ImportDialog
          files={pickerFiles ?? pendingFiles ?? []}
          existingColorCount={doc.layers.length}
          onCancel={() => {
            setPickerFiles(null);
            onConsumeFiles();
          }}
          onImport={(items) => importItems(items)}
        />
      ) : null}

      {poiDialog ? (
        <PoiDialog
          initial={poiDialog.mode === 'edit' ? poiDialog.poi : null}
          lat={poiDialog.mode === 'edit' ? poiDialog.poi.lat : poiDialog.lat}
          lng={poiDialog.mode === 'edit' ? poiDialog.poi.lng : poiDialog.lng}
          onCancel={() => setPoiDialog(null)}
          onSave={(draft: PoiDraft) => {
            if (!active) return;
            guard(() => {
              if (poiDialog.mode === 'edit') {
                commit((current) => updatePoi(current, active.id, poiDialog.poi.id, draft));
              } else {
                commit((current) => addPoi(current, active.id, draft));
              }
              setPoiDialog(null);
            });
          }}
        />
      ) : null}
    </div>
  );
}
