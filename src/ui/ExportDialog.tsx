import { useEffect, useMemo, useState } from 'react';
import { sanitizeFileName } from '../domain/document';
import type { ExportOptions, PlanDocument } from '../domain/types';
import { pathMetaAt, checkPaths } from '../domain/track';
import { planPathExport, zipExportFiles, type PathExportMode, type PathSelection } from '../io/export';
import { downloadBytes, downloadText } from '../io/download';

interface ExportDialogProps {
  doc: PlanDocument;
  initialLayerIds: string[];
  onClose: () => void;
}

interface PathRow {
  layerId: string;
  layerName: string;
  pathIndex: number;
  pathName: string;
  pointCount: number;
  hidden: boolean;
  legName: string | null;
}

function modeTemplateHint(mode: PathExportMode): string {
  if (mode === 'merged') return '{doc}';
  if (mode === 'single') return '{layer}';
  if (mode === 'by-leg') return '{doc}-{leg}';
  return '{layer}-{path}';
}

export function ExportDialog({ doc, initialLayerIds, onClose }: ExportDialogProps) {
  const rows = useMemo<PathRow[]>(() => {
    const result: PathRow[] = [];
    for (const layer of doc.layers) {
      layer.track.segments.forEach((segment, pathIndex) => {
        const meta = pathMetaAt(layer.track, pathIndex);
        const legName =
          meta?.legId ? (layer.legs ?? []).find((leg) => leg.id === meta.legId)?.name ?? null : null;
        result.push({
          layerId: layer.id,
          layerName: layer.name,
          pathIndex,
          pathName: meta?.name ?? `路径 ${pathIndex + 1}`,
          pointCount: segment.length,
          hidden: meta?.visible === false,
          legName,
        });
      });
    }
    return result;
  }, [doc.layers]);

  const [selectedKeys, setSelectedKeys] = useState<string[]>(() => {
    const keys: string[] = [];
    doc.layers.forEach((layer) => {
      if (!initialLayerIds.includes(layer.id)) return;
      layer.track.segments.forEach((segment, pathIndex) => {
        if (segment.length >= 2) keys.push(`${layer.id}:${pathIndex}`);
      });
    });
    if (keys.length > 0) return keys;
    return rows.filter((row) => row.pointCount >= 2).map((row) => `${row.layerId}:${row.pathIndex}`);
  });
  const [mode, setMode] = useState<PathExportMode>('merged');
  const [template, setTemplate] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [includeWaypoints, setIncludeWaypoints] = useState(true);
  const [includeElevation, setIncludeElevation] = useState(true);
  const [includeTime, setIncludeTime] = useState(true);
  const [includeRoutes, setIncludeRoutes] = useState(false);

  const selections = useMemo<PathSelection[]>(
    () =>
      selectedKeys
        .map((key) => {
          const [layerId, pathIndex] = key.split(':');
          return { layerId, pathIndex: Number(pathIndex) };
        })
        .filter((selection) => rows.some((row) => `${row.layerId}:${row.pathIndex}` === `${selection.layerId}:${selection.pathIndex}`)),
    [selectedKeys, rows],
  );

  const selectedRows = useMemo(
    () =>
      selectedKeys
        .map((key) => rows.find((row) => `${row.layerId}:${row.pathIndex}` === key))
        .filter((row): row is PathRow => Boolean(row)),
    [selectedKeys, rows],
  );

  const selectedLayers = useMemo(
    () => new Set(selectedRows.map((row) => row.layerId)),
    [selectedRows],
  );

  const options: ExportOptions = useMemo(
    () => ({
      includeWaypoints,
      includeElevation,
      includeTime,
      includeRoutes,
      fileName: doc.name,
    }),
    [includeWaypoints, includeElevation, includeTime, includeRoutes, doc.name],
  );

  const pathWarnings = useMemo(() => {
    if (mode === 'by-path') return [];
    const warnings: string[] = [];
    for (const layer of doc.layers) {
      if (!selectedLayers.has(layer.id)) continue;
      const check = checkPaths(layer.track);
      const selectedCount = selectedRows.filter((row) => row.layerId === layer.id).length;
      if (selectedCount > 1 && check.pathCount > 1) {
        warnings.push(`图层「${layer.name}」本次选了 ${selectedCount} 条路径；合并导出会生成多个 trkseg，Android 可能拍平跳点。`);
      }
      if (check.orphanPointCount > 0) {
        warnings.push(`图层「${layer.name}」有 ${check.orphanPointCount} 个游离点（单点路径），导出时会忽略这些点。`);
      }
      if (selectedCount > 1 && check.overlapCount > 0) {
        warnings.push(`图层「${layer.name}」有 ${check.overlapCount} 处重合路径未合并；继续导出会保留重复路径。`);
      }
      if (selectedCount > 1 && check.gapCount > 0) {
        warnings.push(
          `图层「${layer.name}」有 ${check.gapCount} 处相近端点（最大 ${Math.round(check.maxGapMeters)} m）未合并；继续导出会保留为多条路径。`,
        );
      }
    }
    return warnings;
  }, [doc.layers, mode, selectedLayers, selectedRows]);

  useEffect(() => {
    setConfirmed(false);
  }, [selectedKeys, mode, template]);

  const plan = useMemo(() => {
    if (selections.length === 0) {
      return { files: [], warnings: ['请至少选择一条路径'], pointCount: 0, byteLength: 0 };
    }
    return planPathExport(doc, selections, options, mode, template);
  }, [doc, selections, options, mode, template]);

  const togglePath = (row: PathRow) => {
    const key = `${row.layerId}:${row.pathIndex}`;
    setSelectedKeys((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  };

  const toggleLayer = (layerId: string) => {
    const layerRows = rows.filter((row) => row.layerId === layerId && row.pointCount >= 2);
    const keys = layerRows.map((row) => `${row.layerId}:${row.pathIndex}`);
    const selected = keys.every((key) => selectedKeys.includes(key));
    setSelectedKeys((current) => {
      if (selected) return current.filter((key) => !keys.includes(key));
      return [...new Set([...current, ...keys])];
    });
  };

  const moveSelection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= selectedKeys.length) return;
    setSelectedKeys((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const download = () => {
    if (plan.files.length === 0) return;
    if (pathWarnings.length > 0 && !confirmed) {
      setConfirmed(true);
      return;
    }
    if (mode === 'by-path' || mode === 'by-leg') {
      const bytes = zipExportFiles(plan.files);
      downloadBytes(`${sanitizeFileName(doc.name)}.zip`, bytes);
    } else {
      downloadText(plan.files[0].name, plan.files[0].content);
    }
  };

  const selectedSegmentCount = selectedRows.length;
  const androidWarning =
    (mode === 'merged' || mode === 'single') && selectedSegmentCount > 1;
  const layerIds = [...new Set(rows.map((row) => row.layerId))];

  return (
    <div className="fixed inset-0 z-[1000] grid place-items-center bg-slate-950/70 p-4 backdrop-blur-sm" data-testid="export-dialog">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl scrollbar-thin">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">导出 GPX</h2>
            <p className="text-xs text-slate-500">路径级选择与顺序；Android 兼容 GPX 1.1</p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-800" aria-label="关闭导出">
            ✕
          </button>
        </div>

        <h3 className="mb-1 text-xs font-semibold uppercase tracking-widest text-slate-400">路径</h3>
        <div className="mb-4 max-h-52 space-y-2 overflow-y-auto rounded-lg border border-slate-800 p-2 scrollbar-thin">
          {layerIds.map((layerId) => {
            const layer = doc.layers.find((item) => item.id === layerId);
            if (!layer) return null;
            const layerRows = rows.filter((row) => row.layerId === layerId && row.pointCount >= 2);
            const allSelected =
              layerRows.length > 0 &&
              layerRows.every((row) => selectedKeys.includes(`${row.layerId}:${row.pathIndex}`));
            return (
              <div key={layerId}>
                <label
                  data-testid={`export-layer-${layer.name}`}
                  className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs text-slate-200 hover:bg-slate-800/60"
                >
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() => toggleLayer(layerId)}
                    className="accent-emerald-500"
                  />
                  <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: layer.color }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{layer.name}</span>
                  <span className="text-[10px] text-slate-500">{layerRows.length} 条路径</span>
                </label>
                <div className="ml-5 space-y-0.5">
                  {layerRows.map((row) => {
                    const key = `${row.layerId}:${row.pathIndex}`;
                    return (
                      <label
                        key={key}
                        data-testid={`export-path-${layer.name}-${row.pathName}`}
                        className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800/50"
                      >
                        <input
                          type="checkbox"
                          checked={selectedKeys.includes(key)}
                          onChange={() => togglePath(row)}
                          className="accent-emerald-500"
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {row.pathName}
                          {row.hidden ? ' · 已隐藏' : ''}
                          {row.legName ? ` · ${row.legName}` : ''}
                        </span>
                        <span className="text-[10px] text-slate-500">{row.pointCount} 点</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <h3 className="mb-1 text-xs font-semibold uppercase tracking-widest text-slate-400">导出顺序</h3>
        <div className="mb-4 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-800 p-2 scrollbar-thin" data-testid="export-order">
          {selectedRows.length === 0 ? (
            <p className="px-1 py-2 text-[11px] text-slate-500">还没有选择路径</p>
          ) : (
            selectedRows.map((row, index) => (
              <div
                key={`${row.layerId}:${row.pathIndex}`}
                data-testid="export-order-item"
                className="flex items-center gap-2 rounded bg-slate-950/40 px-1.5 py-1 text-[11px] text-slate-300"
              >
                <span className="w-5 shrink-0 text-slate-500">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate">
                  {row.layerName} / {row.pathName}
                </span>
                <button
                  type="button"
                  data-testid={`export-up-${index}`}
                  disabled={index === 0}
                  onClick={() => moveSelection(index, -1)}
                  className="rounded px-1 text-slate-400 hover:bg-slate-700/60 disabled:opacity-25"
                  aria-label="路径上移"
                >
                  ↑
                </button>
                <button
                  type="button"
                  data-testid={`export-down-${index}`}
                  disabled={index === selectedRows.length - 1}
                  onClick={() => moveSelection(index, 1)}
                  className="rounded px-1 text-slate-400 hover:bg-slate-700/60 disabled:opacity-25"
                  aria-label="路径下移"
                >
                  ↓
                </button>
              </div>
            ))
          )}
        </div>

        <h3 className="mb-1 text-xs font-semibold uppercase tracking-widest text-slate-400">导出方式</h3>
        <div className="mb-4 grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-4">
          <ModeButton
            active={mode === 'single'}
            disabled={selectedLayers.size > 1}
            onClick={() => setMode('single')}
            testId="export-mode-single"
          >
            每层单独文件
          </ModeButton>
          <ModeButton active={mode === 'merged'} onClick={() => setMode('merged')} testId="export-mode-merged">
            合并为一个 GPX
          </ModeButton>
          <ModeButton active={mode === 'by-leg'} onClick={() => setMode('by-leg')} testId="export-mode-by-leg">
            按行程段 ZIP
          </ModeButton>
          <ModeButton active={mode === 'by-path'} onClick={() => setMode('by-path')} testId="export-mode-zip">
            按路径 ZIP
          </ModeButton>
        </div>

        <div className="mb-4 space-y-1.5 rounded-lg border border-slate-800 p-3 text-xs text-slate-300">
          <Option checked={includeWaypoints} onChange={setIncludeWaypoints} label="包含标注点（wpt，每个图层只写一次）" />
          <Option checked={includeElevation} onChange={setIncludeElevation} label="包含海拔（ele）" />
          <Option checked={includeTime} onChange={setIncludeTime} label="包含时间（time）" />
          <Option checked={includeRoutes} onChange={setIncludeRoutes} label="同时写入路线点（rte/rtept）" testId="export-include-routes" />
        </div>

        <label className="mb-1 block text-xs text-slate-400">
          文件名模板
          <input
            value={template}
            data-testid="export-template"
            onChange={(event) => setTemplate(event.target.value)}
            placeholder={modeTemplateHint(mode)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
          />
        </label>
        <p className="mb-4 text-[10px] text-slate-500">
          可用：{'{doc}'}、{'{layer}'}、{'{leg}'}、{'{path}'}、{'{date}'}；留空使用 {modeTemplateHint(mode)}。
        </p>

        {androidWarning ? (
          <p className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-5 text-amber-200">
            一次写入多个 trkseg；Android 导入时会把所有 trkpt 拍平成一条轨迹，可能产生跳点。需要规避时请改用“按路径 ZIP”。
          </p>
        ) : null}

        {pathWarnings.length > 0 ? (
          <div
            data-testid="export-path-warning"
            className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-5 text-amber-200"
          >
            <p className="font-medium">路径检查提醒</p>
            <ul className="mt-1 space-y-1">
              {pathWarnings.map((warning) => (
                <li key={warning}>· {warning}</li>
              ))}
            </ul>
            {confirmed ? (
              <p className="mt-1 font-medium">已确认：再次点击下载会按当前选择导出。</p>
            ) : (
              <p className="mt-1">再次点击下载按钮，确认继续导出。</p>
            )}
          </div>
        ) : null}

        {plan.warnings.length > 0 ? (
          <ul className="mb-3 space-y-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
            {plan.warnings.map((warning) => (
              <li key={warning}>· {warning}</li>
            ))}
          </ul>
        ) : null}

        <div className="mb-4 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-400">
          <p>
            预计导出 <span className="font-mono text-slate-200">{plan.pointCount}</span> 个轨迹点，
            <span className="font-mono text-slate-200"> {(plan.byteLength / 1024).toFixed(1)} KB</span>
            {plan.files.length > 1 ? `，${plan.files.length} 个文件` : plan.files[0] ? `，文件 ${plan.files[0].name}` : ''}
          </p>
          {plan.files.length > 1 ? (
            <p className="mt-1 truncate text-[10px] text-slate-500">文件：{plan.files.map((file) => file.name).join('、')}</p>
          ) : null}
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300">
            取消
          </button>
          <button
            type="button"
            data-testid="export-download"
            disabled={plan.files.length === 0}
            onClick={download}
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {pathWarnings.length > 0 && !confirmed ? '确认检查结果并导出' : '下载'}
          </button>
        </div>
      </div>
    </div>
  );
}

function ModeButton({
  active,
  disabled,
  onClick,
  children,
  testId,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
  testId: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-lg border px-2 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200' : 'border-slate-700 text-slate-300 hover:bg-slate-800'
      }`}
    >
      {children}
    </button>
  );
}

function Option({
  checked,
  onChange,
  label,
  testId,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  testId?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        data-testid={testId}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="accent-emerald-500"
      />
      <span>{label}</span>
    </label>
  );
}
