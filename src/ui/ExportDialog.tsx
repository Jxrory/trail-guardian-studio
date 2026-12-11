import { useEffect, useMemo, useState } from 'react';
import { sanitizeFileName } from '../domain/document';
import type { ExportOptions, PlanDocument } from '../domain/types';
import { planExport, zipExportFiles, type ExportMode } from '../io/export';
import { checkPaths } from '../domain/track';
import { downloadBytes, downloadText } from '../io/download';

interface ExportDialogProps {
  doc: PlanDocument;
  initialLayerIds: string[];
  onClose: () => void;
}

type Mode = ExportMode | 'zip';

export function ExportDialog({ doc, initialLayerIds, onClose }: ExportDialogProps) {
  const [selected, setSelected] = useState<string[]>(initialLayerIds);
  const [mode, setMode] = useState<Mode>(initialLayerIds.length > 1 ? 'merged' : 'single');
  const [confirmed, setConfirmed] = useState(false);
  const [includeWaypoints, setIncludeWaypoints] = useState(true);
  const [includeElevation, setIncludeElevation] = useState(true);
  const [includeTime, setIncludeTime] = useState(true);
  const [fileName, setFileName] = useState(
    initialLayerIds.length === 1
      ? doc.layers.find((layer) => layer.id === initialLayerIds[0])?.name ?? doc.name
      : `${doc.name}-合并`,
  );

  const options: ExportOptions = useMemo(
    () => ({ includeWaypoints, includeElevation, includeTime, fileName }),
    [includeWaypoints, includeElevation, includeTime, fileName],
  );

  const orderedSelected = useMemo(
    () => doc.layers.filter((layer) => selected.includes(layer.id)).map((layer) => layer.id),
    [doc.layers, selected],
  );

  const pathWarnings = useMemo(() => {
    const warnings: string[] = [];
    for (const layer of doc.layers) {
      if (!selected.includes(layer.id)) continue;
      const check = checkPaths(layer.track);
      if (check.pathCount > 1) {
        warnings.push(`图层「${layer.name}」包含 ${check.pathCount} 条路径；继续导出会把它们同时写入 GPX，Android 会拍平所有 trkpt，可能产生跳点。`);
      }
      if (check.orphanPointCount > 0) {
        warnings.push(`图层「${layer.name}」有 ${check.orphanPointCount} 个游离点（单点路径），导出时会忽略这些点。`);
      }
      if (check.overlapCount > 0) {
        warnings.push(`图层「${layer.name}」有 ${check.overlapCount} 处重合路径未合并；继续导出会保留重复路径。`);
      }
      if (check.gapCount > 0) {
        warnings.push(
          `图层「${layer.name}」有 ${check.gapCount} 处相近端点（最大 ${Math.round(check.maxGapMeters)} m）未合并；继续导出会保留为多条路径。`,
        );
      }
    }
    return warnings;
  }, [doc.layers, selected]);

  useEffect(() => {
    setConfirmed(false);
  }, [selected, mode]);

  const plan = useMemo(() => {
    if (orderedSelected.length === 0) return { files: [], warnings: ['请至少选择一个图层'], pointCount: 0, byteLength: 0 };
    return planExport(doc, orderedSelected, options, mode === 'zip' ? 'single' : mode);
  }, [doc, orderedSelected, options, mode]);

  const toggle = (layerId: string) => {
    setSelected((current) => {
      const next = current.includes(layerId)
        ? current.filter((id) => id !== layerId)
        : [...current, layerId];
      if (next.length > 1 && mode === 'single') setMode('merged');
      return next;
    });
  };

  const download = () => {
    if (plan.files.length === 0) return;
    if (pathWarnings.length > 0 && !confirmed) {
      setConfirmed(true);
      return;
    }
    if (mode === 'zip') {
      const bytes = zipExportFiles(plan.files);
      downloadBytes(`${sanitizeFileName(fileName)}.zip`, bytes);
    } else {
      downloadText(plan.files[0].name, plan.files[0].content);
    }
  };

  const multiPath = doc.layers.some(
    (layer) => selected.includes(layer.id) && checkPaths(layer.track).pathCount > 1,
  );
  const androidWarning = (mode === 'merged' && selected.length > 1) || multiPath;

  return (
    <div className="fixed inset-0 z-[1000] grid place-items-center bg-slate-950/70 p-4 backdrop-blur-sm" data-testid="export-dialog">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl scrollbar-thin">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">导出 GPX</h2>
            <p className="text-xs text-slate-500">与 Android 端兼容的 GPX 1.1</p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-800">
            ✕
          </button>
        </div>

        <h3 className="mb-1 text-xs font-semibold uppercase tracking-widest text-slate-400">图层</h3>
        <div className="mb-4 max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-800 p-2 scrollbar-thin">
          {doc.layers.map((layer) => (
            <label key={layer.id} data-testid={`export-layer-${layer.name}`} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs text-slate-300 hover:bg-slate-800/60">
              <input
                type="checkbox"
                checked={selected.includes(layer.id)}
                onChange={() => toggle(layer.id)}
                className="accent-emerald-500"
              />
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: layer.color }} />
              <span className="min-w-0 flex-1 truncate">{layer.name}</span>
              <span className="text-[10px] text-slate-500">
                {layer.track.segments.reduce((total, segment) => total + segment.length, 0)} 点
              </span>
            </label>
          ))}
        </div>

        <h3 className="mb-1 text-xs font-semibold uppercase tracking-widest text-slate-400">导出方式</h3>
        <div className="mb-4 grid grid-cols-3 gap-1.5 text-xs">
          <ModeButton
            active={mode === 'single'}
            disabled={selected.length > 1}
            onClick={() => setMode('single')}
            testId="export-mode-single"
          >
            合并为单文件（1 层）
          </ModeButton>
          <ModeButton
            active={mode === 'merged'}
            onClick={() => setMode('merged')}
            testId="export-mode-merged"
          >
            合并为一个 GPX
          </ModeButton>
          <ModeButton active={mode === 'zip'} onClick={() => setMode('zip')} testId="export-mode-zip">
            每层单独文件（ZIP）
          </ModeButton>
        </div>

        <div className="mb-4 space-y-1.5 rounded-lg border border-slate-800 p-3 text-xs text-slate-300">
          <Option checked={includeWaypoints} onChange={setIncludeWaypoints} label="包含标注点（wpt）" />
          <Option checked={includeElevation} onChange={setIncludeElevation} label="包含海拔（ele）" />
          <Option checked={includeTime} onChange={setIncludeTime} label="包含时间（time）" />
        </div>
        <p className="mb-3 text-[11px] text-slate-500">路径颜色仅用于网页编辑器，不会写入 GPX；Android 端不会显示这些颜色。</p>

        <label className="mb-4 block text-xs text-slate-400">
          文件名（不含扩展名）
          <input
            value={fileName}
            onChange={(event) => setFileName(event.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-emerald-500"
          />
        </label>

        {androidWarning ? (
          <p className="mb-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-5 text-amber-200">
            导出会生成多个 trk/trkseg。Android 导入时会把所有 trkpt 拍平成一条轨迹，多路径或分叉结构可能产生跳点。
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
              <p className="mt-1 font-medium">已确认：再次点击下载会同时导出全部路径。</p>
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
            {mode === 'zip' ? `，${plan.files.length} 个文件` : plan.files[0] ? `，文件 ${plan.files[0].name}` : ''}
          </p>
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
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="accent-emerald-500" />
      {label}
    </label>
  );
}
