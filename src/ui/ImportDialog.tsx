import { useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { formatCoordinate, formatDateTime } from '../lib/format';
import { combineBounds } from '../domain/document';
import { boundsOfPoints, boundsOfSegments } from '../domain/geo';
import type { Bounds, ImportOptions, ImportedFile } from '../domain/types';
import { parseTrackFile } from '../io/gpx';

interface ImportDialogProps {
  files: File[];
  existingColorCount: number;
  onCancel: () => void;
  onImport: (items: Array<{ fileName: string; text: string; options: ImportOptions }>) => void;
}

interface FilePreview {
  key: string;
  fileName: string;
  text: string;
  parsed: ImportedFile | null;
  error: string | null;
  loading: boolean;
}

interface PreviewStats {
  pointCount: number;
  segmentCount: number;
  waypointCount: number;
  times: number[];
  bounds: Bounds | null;
}

const IDENTITY_OPTIONS: Array<{
  value: ImportOptions['identity'];
  label: string;
  detail: string;
}> = [
  {
    value: 'reference',
    label: '参考轨迹（锁定）',
    detail: '只读参考，避免误改',
  },
  {
    value: 'mine',
    label: '我的轨迹',
    detail: '可直接编辑',
  },
];

const CORRECTION_OPTIONS: Array<{
  value: ImportOptions['correction'];
  label: string;
  detail: string;
}> = [
  { value: 'none', label: '不纠偏', detail: 'WGS84 原样导入' },
  { value: 'gcj02', label: 'GCJ-02', detail: '转为 WGS84' },
  { value: 'bd09', label: 'BD-09', detail: '转为 WGS84' },
];

function analyzeFile(file: ImportedFile): PreviewStats {
  const segments = file.tracks.flatMap((track) => track.segments);
  const pointCount = segments.reduce((total, segment) => total + segment.length, 0);
  const segmentCount = file.tracks.reduce((total, track) => total + track.segments.length, 0);
  const times = [
    ...segments.flatMap((segment) =>
      segment.map((point) => point.time).filter((time): time is number => time !== null),
    ),
    ...file.waypoints
      .map((waypoint) => waypoint.time)
      .filter((time): time is number => time !== null),
  ];

  return {
    pointCount,
    segmentCount,
    waypointCount: file.waypoints.length,
    times,
    bounds: combineBounds(
      boundsOfSegments(segments),
      boundsOfPoints(file.waypoints),
    ),
  };
}

function estimateLayerCount(file: ImportedFile, options: ImportOptions): number {
  if (file.tracks.length === 0) {
    return options.includeWaypoints && file.waypoints.length > 0 ? 1 : 0;
  }
  if (!options.splitPerTrk) return 1;
  const trkCount = file.tracks.filter((track) => track.kind !== 'rte').length;
  const routeCount = file.tracks.some((track) => track.kind === 'rte') ? 1 : 0;
  return trkCount + routeCount;
}

function timeRangeLabel(times: number[]): string {
  if (times.length === 0) return '无时间';
  let start = Infinity;
  let end = -Infinity;
  for (const time of times) {
    if (time < start) start = time;
    if (time > end) end = time;
  }
  return start === end ? formatDateTime(start) : `${formatDateTime(start)} ~ ${formatDateTime(end)}`;
}

function boundsLabel(bounds: Bounds | null): string {
  if (!bounds) return '无坐标';
  return `N ${formatCoordinate(bounds.north, 5)} · E ${formatCoordinate(bounds.east, 5)} · S ${formatCoordinate(bounds.south, 5)} · W ${formatCoordinate(bounds.west, 5)}`;
}

function ToggleRow({
  checked,
  label,
  detail,
  testId,
  onChange,
}: {
  checked: boolean;
  label: string;
  detail: string;
  testId: string;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-700/60 bg-slate-900/60 px-3 py-2.5 text-left transition hover:border-slate-600"
    >
      <span>
        <span className="block text-sm font-medium text-slate-200">{label}</span>
        <span className="mt-0.5 block text-[11px] text-slate-500">{detail}</span>
      </span>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
          checked ? 'bg-emerald-500' : 'bg-slate-600'
        }`}
      >
        <span
          className={`absolute h-4 w-4 rounded-full bg-slate-100 transition ${
            checked ? 'left-[18px]' : 'left-0.5'
          }`}
        />
      </span>
    </button>
  );
}

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-700/50 bg-slate-950/40 px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-0.5 truncate text-xs text-slate-200" title={value}>
        {value}
      </div>
    </div>
  );
}

export function ImportDialog({
  files,
  existingColorCount,
  onCancel,
  onImport,
}: ImportDialogProps) {
  const [entries, setEntries] = useState<FilePreview[]>([]);
  const [options, setOptions] = useState<ImportOptions>({
    identity: 'reference',
    splitPerTrk: false,
    correction: 'none',
    includeWaypoints: true,
  });

  useEffect(() => {
    let cancelled = false;

    if (files.length === 0) {
      setEntries([]);
      return () => {
        cancelled = true;
      };
    }

    const keys = files.map(
      (file, index) => `${index}:${file.name}:${file.size}:${file.lastModified}`,
    );
    setEntries(
      files.map((file, index) => ({
        key: keys[index],
        fileName: file.name,
        text: '',
        parsed: null,
        error: null,
        loading: true,
      })),
    );

    const load = async () => {
      const results = await Promise.all(
        files.map(async (file, index): Promise<FilePreview> => {
          try {
            const text = await file.text();
            const parsed = parseTrackFile(file.name, text);
            const stats = analyzeFile(parsed);
            if (stats.pointCount === 0 && stats.waypointCount === 0) {
              throw new Error('没有可导入的轨迹或标注点');
            }
            return {
              key: keys[index],
              fileName: file.name,
              text,
              parsed,
              error: null,
              loading: false,
            };
          } catch (error) {
            return {
              key: keys[index],
              fileName: file.name,
              text: '',
              parsed: null,
              error: error instanceof Error ? error.message : '文件解析失败',
              loading: false,
            };
          }
        }),
      );
      if (!cancelled) setEntries(results);
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [files]);

  const updateOption = <K extends keyof ImportOptions>(key: K, value: ImportOptions[K]) => {
    setOptions((current) => ({ ...current, [key]: value }));
  };

  const loading = entries.some((entry) => entry.loading);
  const successfulEntries = entries.filter(
    (entry): entry is FilePreview & { parsed: ImportedFile } =>
      !entry.loading && !entry.error && entry.parsed !== null,
  );
  const importableEntries = successfulEntries.filter(
    (entry) => estimateLayerCount(entry.parsed, options) > 0,
  );
  const newLayerCount = importableEntries.reduce(
    (total, entry) => total + estimateLayerCount(entry.parsed, options),
    0,
  );
  const totalLayerCount = Math.max(0, existingColorCount) + newLayerCount;

  const confirmImport = () => {
    if (loading || importableEntries.length === 0) return;
    onImport(
      importableEntries.map((entry) => ({
        fileName: entry.fileName,
        text: entry.text,
        options: { ...options },
      })),
    );
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      data-testid="import-dialog"
      onKeyDown={handleKeyDown}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-dialog-title"
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700/70 bg-slate-900 shadow-2xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-800 bg-slate-900/95 px-5 py-4">
          <div>
            <h2 id="import-dialog-title" className="text-base font-semibold text-slate-100">
              导入轨迹
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              预览 GPX / KML 内容，并为全部文件选择统一的导入选项。
            </p>
          </div>
          <div className="flex items-center gap-2">
            {loading ? (
              <span className="flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[11px] text-amber-200">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />
                正在解析…
              </span>
            ) : (
              <span className="rounded-full border border-slate-700 bg-slate-800/70 px-3 py-1 text-[11px] text-slate-400">
                {files.length} 个文件
              </span>
            )}
          </div>
        </header>

        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-slate-400">
              文件预览
            </h3>
            {entries.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/30 px-4 py-8 text-center text-sm text-slate-500">
                没有待导入的文件
              </div>
            ) : (
              <div className="space-y-3">
                {entries.map((entry) => {
                  const stats = entry.parsed ? analyzeFile(entry.parsed) : null;
                  const estimatedLayers = entry.parsed
                    ? estimateLayerCount(entry.parsed, options)
                    : 0;
                  const splitHint =
                    entry.parsed &&
                    options.splitPerTrk &&
                    options.includeWaypoints &&
                    entry.parsed.waypoints.length > 0;

                  return (
                    <article
                      key={entry.key}
                      className={`rounded-xl border p-3.5 ${
                        entry.error
                          ? 'border-rose-500/30 bg-rose-950/15'
                          : 'border-slate-700/60 bg-slate-950/35'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <h4 className="truncate text-sm font-medium text-slate-100" title={entry.fileName}>
                            {entry.fileName}
                          </h4>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {entry.loading
                              ? '读取并解析文件…'
                              : entry.error
                                ? '无法导入此文件'
                                : `预计生成 ${estimatedLayers} 个图层`}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] ${
                            entry.loading
                              ? 'border-amber-400/30 bg-amber-400/10 text-amber-200'
                              : entry.error
                                ? 'border-rose-400/30 bg-rose-400/10 text-rose-200'
                                : estimatedLayers === 0
                                  ? 'border-slate-600 bg-slate-800 text-slate-400'
                                  : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
                          }`}
                        >
                          {entry.loading ? '解析中' : entry.error ? '失败' : '可导入'}
                        </span>
                      </div>

                      {entry.loading ? (
                        <div className="mt-3 space-y-2">
                          <div className="h-2 w-2/3 animate-pulse rounded bg-slate-700/60" />
                          <div className="h-10 animate-pulse rounded-lg bg-slate-800/60" />
                        </div>
                      ) : entry.error ? (
                        <p className="mt-3 rounded-lg border border-rose-500/20 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                          {entry.error}
                        </p>
                      ) : stats ? (
                        <>
                          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <MetaItem label="轨迹点" value={`${stats.pointCount}`} />
                            <MetaItem label="路径数" value={`${stats.segmentCount}`} />
                            <MetaItem label="标注点" value={`${stats.waypointCount}`} />
                            <MetaItem label="图层" value={`${estimatedLayers}`} />
                          </div>
                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            <MetaItem label="时间范围" value={timeRangeLabel(stats.times)} />
                            <MetaItem label="边界框" value={boundsLabel(stats.bounds)} />
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] ${
                                entry.parsed && entry.parsed.skippedPoints > 0
                                  ? 'border border-amber-400/30 bg-amber-400/10 text-amber-200'
                                  : 'border border-slate-700 bg-slate-800/70 text-slate-400'
                              }`}
                            >
                              跳过 {entry.parsed?.skippedPoints ?? 0} 个点
                            </span>
                            {splitHint ? (
                              <span className="rounded-full border border-sky-400/25 bg-sky-400/10 px-2 py-0.5 text-[10px] text-sky-200">
                                标注点将归入第一个拆分图层
                              </span>
                            ) : null}
                            {stats.pointCount > 50_000 ? (
                              <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
                                点数较多，导入后建议简化
                              </span>
                            ) : null}
                          </div>

                          {entry.parsed && entry.parsed.warnings.length > 0 ? (
                            <ul className="mt-2 space-y-1">
                              {entry.parsed.warnings.map((warning) => (
                                <li
                                  key={warning}
                                  className="rounded-lg border border-amber-400/20 bg-amber-400/5 px-2.5 py-1.5 text-[11px] text-amber-200"
                                >
                                  {warning}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <section className="mt-5 space-y-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-widest text-slate-400">
                导入选项
              </h3>
              <p className="mt-1 text-[11px] text-slate-500">以下选项将应用到所有成功解析的文件。</p>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] uppercase tracking-wider text-slate-500">身份</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {IDENTITY_OPTIONS.map((option) => {
                  const selected = options.identity === option.value;
                  return (
                    <label
                      key={option.value}
                      className={`cursor-pointer rounded-xl border px-3 py-2.5 transition ${
                        selected
                          ? 'border-emerald-400/70 bg-emerald-400/10'
                          : 'border-slate-700/60 bg-slate-900/60 hover:border-slate-600'
                      }`}
                    >
                      <input
                        type="radio"
                        name="import-identity"
                        value={option.value}
                        checked={selected}
                        onChange={() => updateOption('identity', option.value)}
                        className="sr-only"
                      />
                      <span className="flex items-center gap-2">
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${
                            selected ? 'bg-emerald-400' : 'bg-slate-600'
                          }`}
                        />
                        <span className="text-sm font-medium text-slate-200">{option.label}</span>
                      </span>
                      <span className="mt-1 block pl-[18px] text-[11px] text-slate-500">
                        {option.detail}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <ToggleRow
              checked={options.splitPerTrk}
              label="每个 trk 拆分为独立图层"
              detail="默认将文件内所有 trk / trkseg 合并为一个图层"
              testId="import-split"
              onChange={(value) => updateOption('splitPerTrk', value)}
            />

            <div>
              <div className="mb-1.5 text-[11px] uppercase tracking-wider text-slate-500">坐标纠偏</div>
              <div className="grid grid-cols-3 gap-2">
                {CORRECTION_OPTIONS.map((option) => {
                  const selected = options.correction === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => updateOption('correction', option.value)}
                      className={`rounded-lg border px-2 py-2 text-left transition ${
                        selected
                          ? 'border-emerald-400/70 bg-emerald-400/10 text-emerald-100'
                          : 'border-slate-700/60 bg-slate-900/60 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <span className="block text-xs font-medium">{option.label}</span>
                      <span className="mt-0.5 block text-[10px] text-slate-500">{option.detail}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <ToggleRow
              checked={options.includeWaypoints}
              label="导入标注点"
              detail="将文件内 wpt / Point 一并写入对应图层"
              testId="import-waypoints"
              onChange={(value) => updateOption('includeWaypoints', value)}
            />
          </section>
        </div>

        <footer className="flex shrink-0 flex-col gap-3 border-t border-slate-800 bg-slate-900/95 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs">
            <p className="text-slate-300">
              将生成 <span className="font-semibold text-emerald-300">{newLayerCount}</span> 个图层
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              现有 {Math.max(0, existingColorCount)} 个 · 导入后共 {totalLayerCount} 个
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="import-cancel"
              onClick={onCancel}
              className="rounded-lg border border-slate-700 px-3.5 py-2 text-sm text-slate-300 transition hover:border-slate-500 hover:bg-slate-800/70"
            >
              取消
            </button>
            <button
              type="button"
              data-testid="import-confirm"
              disabled={loading || importableEntries.length === 0}
              onClick={confirmImport}
              className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-950/30 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400 disabled:shadow-none"
            >
              {loading ? '解析中…' : `导入 ${importableEntries.length} 个文件`}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
