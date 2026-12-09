import { useEffect, useMemo, useRef, useState } from 'react';
import type L from 'leaflet';
import type { Correction, DependencyStatus, ImportOptions, Poi, PoiDraft, TrackLayer, TrackPoint } from '../domain/types';
import {
  addLayer,
  addPoi,
  applyCorrectionToLayer,
  createLayer,
  duplicateLayer,
  layersFromImportedFile,
  joinLayerSegments,
  layerBounds,
  nextColor,
  removeLayer,
  removePoi,
  reorderLayer,
  setLayerColor,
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
  appendSegments,
  buildProfile,
  deleteSelection,
  emptyTrack,
  extractSegmentRange,
  layerStats,
  reverseTrack,
  selectionFromRange,
  splitTrack,
  simplifyTrack,
} from '../domain/track';
import { distanceMeters } from '../domain/geo';
import { parseTrackFile } from '../io/gpx';
import { sampleElevation } from '../map/terrainSampler';
import { EditorMap, selectedRange, type EditorTool, type DrawTarget } from '../map/EditorMap';
import { useEditorStore } from '../store/editorStore';
import { useSettingsStore } from '../store/settingsStore';
import { ImportDialog } from './ImportDialog';
import { PoiDialog } from './PoiDialog';
import { ExportDialog } from './ExportDialog';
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
}

type PoiDialogState =
  | { mode: 'add'; lat: number; lng: number }
  | { mode: 'edit'; poi: Poi }
  | null;

export function Editor({ saveState, pendingFiles, onConsumeFiles, onBack, onSaveNow }: EditorProps) {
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
  const [simplifyOpen, setSimplifyOpen] = useState(false);
  const [simplifyTolerance, setSimplifyTolerance] = useState(5);
  const [map, setMap] = useState<L.Map | null>(null);
  const [status, setStatus] = useState<DependencyStatus>({ satellite: 'loading', labels: 'loading', contours: 'loading' });
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);

  if (!doc) return null;
  const active = doc.layers.find((layer) => layer.id === doc.activeLayerId) ?? null;
  const stats = active ? layerStats(active) : null;
  const profile = active ? buildProfile(active.track) : [];
  const range = selectedRange(active?.track ?? { segments: [] }, selection);
  const simplifyPreview = useMemo(() => {
    if (!active) return null;
    const simplified = simplifyTrack(active.track, simplifyTolerance);
    return { points: allPoints(simplified).length, segments: simplified.segments.length };
  }, [active, simplifyTolerance]);

  const notify = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage((current) => (current === text ? null : current)), 2600);
  };

  const guard = (action: () => void) => {
    try {
      action();
    } catch (error) {
      if (error instanceof LayerLockedError) notify('该图层已锁定，解锁后才能编辑');
      else notify(error instanceof Error ? error.message : '操作失败');
    }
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

  const handleDrawComplete = async (rawPoints: TrackPoint[]) => {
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
    guard(() => {
      commit((current) =>
        updateLayerTrack(current, active.id, (track) => {
          const appended = appendPointsToTrack(track, points, drawTarget);
          return appended;
        }),
      );
      notify(drawTarget === 'start' ? '已追加到轨迹起点' : '已追加到轨迹终点');
    });
  };

  const setActiveLayerView = (layerId: string) => {
    setActiveLayerId(layerId);
  };

  const appendPointsToTrack = (track: ReturnType<typeof emptyTrack>, points: TrackPoint[], target: DrawTarget) => {
    const next = {
      segments: track.segments.map((segment) => segment.map((point) => ({ ...point }))),
    };
    if (next.segments.length === 0) {
      next.segments.push(points.map((point) => ({ ...point })));
      return next;
    }
    if (target === 'end') {
      next.segments[next.segments.length - 1].push(...points.map((point) => ({ ...point })));
    } else {
      next.segments[0].unshift(...points.map((point) => ({ ...point })).reverse());
    }
    return next;
  };

  const deleteSelected = () => {
    if (!selection) return;
    guard(() => {
      commit((current) =>
        updateLayerTrack(current, selection.layerId, (track) => deleteSelection(track, selection.vertices)),
      );
      notify('已删除选中区间');
    });
  };

  const copySelection = () => {
    if (!selection || !active) return;
    const contiguous = selectedRange(active.track, selection);
    if (!contiguous) {
      notify('复制需要同一轨迹段内的连续选区');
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
    const targetLayer = active && !active.locked ? active : null;
    const clipboardPoints = clipboard.segments.reduce((total, segment) => total + segment.length, 0);
    if (!targetLayer) {
      if (active?.locked) {
        notify('活动图层已锁定，无法粘贴');
        return;
      }
      const layer = createLayer({
        name: `${clipboard.sourceLayerName} 片段`,
        track: { segments: clipboard.segments.map((segment) => segment.map((point) => ({ ...point }))) },
        color: nextColor(doc.layers),
      });
      commit((current) => addLayer(current, layer));
      notify('已粘贴为新图层');
      return;
    }
    const targetPoints = allPoints(targetLayer.track);
    const clipboardStart = clipboard.segments[0]?.[0];
    const gap =
      targetPoints.length > 0 && clipboardStart ? distanceMeters(targetPoints[targetPoints.length - 1], clipboardStart) : 0;
    guard(() => {
      commit((current) =>
        updateLayerTrack(current, targetLayer.id, (track) => appendSegments(track, clipboard.segments, 'end')),
      );
      notify(gap > 0.5 ? `已粘贴并直线连接，间距 ${Math.round(gap)} m` : `已粘贴 ${clipboardPoints} 个点`);
    });
  };

  const splitSelected = () => {
    if (!active || !range) return;
    const vertex = { segment: range.segment, index: range.start };
    const { first, second } = splitTrack(active.track, vertex);
    if (second.segments.length === 0) {
      notify('选区位置无法分割');
      return;
    }
    const layer = createLayer({
      name: `${active.name} 2`,
      track: second,
      color: nextColor(doc.layers),
    });
    guard(() => {
      commit((current) => {
        const updated = updateLayerTrack(current, active.id, () => first);
        return addLayer(updated, layer);
      });
      notify('已分割为新图层');
    });
  };

  const simplify = () => {
    if (!active) return;
    guard(() => {
      commit((current) => updateLayerTrack(current, active.id, (track) => simplifyTrack(track, simplifyTolerance)));
      setSimplifyOpen(false);
      notify('已简化轨迹');
    });
  };

  const correct = (correction: Correction) => {
    if (!active || correction === 'none') return;
    commit((current) => applyCorrectionToLayer(current, active.id, correction));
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



  const actionsRef = useRef({
    undo,
    redo,
    deleteSelected,
    copySelection,
    paste,
    setTool,
    onSaveNow,
  });
  actionsRef.current = { undo, redo, deleteSelected, copySelection, paste, setTool, onSaveNow };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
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
      if (!mod && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'v') actionsRef.current.setTool('select');
        if (key === 'd') actionsRef.current.setTool('draw');
        if (key === 'f') actionsRef.current.setTool('freehand');
        if (key === 'p') actionsRef.current.setTool('poi');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
          value={doc.name}
          onChange={(event) => commit((current) => ({ ...current, name: event.target.value, updatedAt: Date.now() }))}
          className="w-56 rounded border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-slate-100 outline-none hover:border-slate-700 focus:border-emerald-500"
        />
        <button
          type="button"
          title="撤销 (Ctrl/Cmd+Z)"
          disabled={undoStack.length === 0}
          onClick={undo}
          className="rounded px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-30"
        >
          ↶
        </button>
        <button
          type="button"
          title="重做 (Ctrl/Cmd+Shift+Z)"
          disabled={redoStack.length === 0}
          onClick={redo}
          className="rounded px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-30"
        >
          ↷
        </button>
        <span className="ml-auto text-[11px] text-slate-500">Ctrl/Cmd+S 立即保存</span>
        <button
          type="button"
          onClick={onSaveNow}
          className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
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

      {saveState === 'failed' ? (
        <div className="border-b border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs text-rose-200">
          保存失败：浏览器存储可能已满或被禁用。请先导出一个备份，再刷新页面重试。
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900/50">
          <LayerPanel
            doc={doc}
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
              if (layer && window.confirm(`删除图层「${layer.name}」？轨迹与标注点会一并删除。`)) {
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
            />
          </div>
        </aside>

        <main className="relative min-h-0 min-w-0 flex-1">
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
            onDrawComplete={(points) => void handleDrawComplete(points)}
            onAddPoi={(lat, lng) => {
              if (!active) {
                notify('请先选择一个活动图层');
                return;
              }
              if (active.locked) {
                notify('活动图层已锁定，解锁后才能添加标注点');
                return;
              }
              setPoiDialog({ mode: 'add', lat, lng });
            }}
            onEditPoi={(layerId, poiId) => {
              const layer = doc.layers.find((item) => item.id === layerId);
              const poi = layer?.pois.find((item) => item.id === poiId);
              if (poi && layer) setPoiDialog({ mode: 'edit', poi });
            }}
            onMoveVertex={(layerId, vertex, lat, lng) => {
              guard(() => {
                commit((current) =>
                  updateLayerTrack(current, layerId, (track) => ({
                    segments: track.segments.map((segment, segmentIndex) =>
                      segment.map((point, pointIndex) =>
                        segmentIndex === vertex.segment && pointIndex === vertex.index ? { ...point, lat, lng } : point,
                      ),
                    ),
                  })),
                );
              });
            }}
            onMovePoi={(layerId, poiId, lat, lng) => {
              guard(() => commit((current) => updatePoi(current, layerId, poiId, { lat, lng })));
            }}
            onInsertVertexAt={(segment, index, fraction) => {
              if (!active) return;
              const track = active.track;
              const seg = track.segments[segment];
              const next = seg[index];
              if (!next) return;
              const previous = seg[index];
              const point = {
                lat: previous.lat + (next.lat - previous.lat) * fraction,
                lng: previous.lng + (next.lng - previous.lng) * fraction,
                ele: previous.ele !== null && next.ele !== null ? Math.round(previous.ele + (next.ele - previous.ele) * fraction) : null,
                time: previous.time !== null && next.time !== null ? Math.round(previous.time + (next.time - previous.time) * fraction) : null,
              };
              guard(() => {
                commit((current) =>
                  updateLayerTrack(current, active.id, (currentTrack) => ({
                    segments: currentTrack.segments.map((item, segmentIndex) =>
                      segmentIndex === segment
                        ? [...item.slice(0, index + 1), point, ...item.slice(index + 1)]
                        : item,
                    ),
                  })),
                );
              });
            }}
            onStatusMessage={(text) => (text ? notify(text) : null)}
            onMapReady={setMap}
          />
          <div className="pointer-events-none absolute right-3 top-3 z-[500] w-64">
            <div className="pointer-events-auto">
              <SettingsPanel
                satelliteEnabled={settings.satelliteEnabled}
                labelsEnabled={settings.labelsEnabled}
                contoursEnabled={settings.contoursEnabled}
                contourOpacity={settings.contourOpacity}
                status={status}
                onChange={settings.update}
              />
            </div>
          </div>
          <div className="pointer-events-none absolute left-3 top-3 z-[500] max-w-[calc(100%-1.5rem)]">
            <div className="pointer-events-auto">
              <Toolbar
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
          <LayerDetails
            layer={active}
            stats={stats}
            selection={selection}
            canSplit={Boolean(range)}
            onSplit={splitSelected}
            onReverse={() => {
              if (!active) return;
              guard(() => commit((current) => updateLayerTrack(current, active.id, (track) => reverseTrack(track))));
            }}
            onSimplify={() => setSimplifyOpen(true)}
            onJoin={() => {
              if (!active) return;
              guard(() => {
                const result = joinLayerSegments(doc, active.id);
                commit(() => result.doc);
                notify(result.gaps.length > 0 ? `已连接 ${result.gaps.length} 处轨迹段` : '没有可连接的轨迹段');
              });
            }}
            onClear={() => {
              if (!active) return;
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
        <div className="fixed inset-0 z-[800] grid place-items-center bg-slate-950/70 p-4">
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
              容差 {simplifyTolerance} m → {simplifyPreview?.points ?? 0} 点 / {simplifyPreview?.segments ?? 0} 段（当前 {stats?.pointCount ?? 0} 点）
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

      {exportLayerIds ? (
        <ExportDialog doc={doc} initialLayerIds={exportLayerIds} onClose={() => setExportLayerIds(null)} />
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
