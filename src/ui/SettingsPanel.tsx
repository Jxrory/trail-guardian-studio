import type { DependencyStatus } from '../domain/types';

interface SettingsPanelProps {
  satelliteEnabled: boolean;
  labelsEnabled: boolean;
  contoursEnabled: boolean;
  contourOpacity: number;
  status: DependencyStatus;
  onChange: (patch: {
    satelliteEnabled?: boolean;
    labelsEnabled?: boolean;
    contoursEnabled?: boolean;
    contourOpacity?: number;
  }) => void;
}

function Toggle({
  checked,
  onChange,
  label,
  testId,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  testId: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between rounded-lg px-2 py-2 text-sm text-slate-200 transition hover:bg-slate-800/70"
    >
      <span>{label}</span>
      <span
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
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

const STATUS_STYLE: Record<string, string> = {
  ready: 'text-emerald-300',
  loading: 'text-amber-300',
  error: 'text-rose-300',
  idle: 'text-slate-500',
};

export function SettingsPanel({
  satelliteEnabled,
  labelsEnabled,
  contoursEnabled,
  contourOpacity,
  status,
  onChange,
}: SettingsPanelProps) {
  const satelliteText = satelliteEnabled
    ? status.satellite === 'ready'
      ? '已加载'
      : status.satellite === 'loading'
        ? '加载中'
        : '不可用'
    : '已关闭';
  const labelsText = labelsEnabled
    ? status.labels === 'ready'
      ? '已加载'
      : status.labels === 'loading'
        ? '加载中'
        : '不可用'
    : '已关闭';
  const contourText = contoursEnabled
    ? status.contours === 'ready'
      ? '已生成'
      : status.contours === 'loading'
        ? '生成中'
        : '加载失败'
    : '已关闭';

  return (
    <div data-testid="settings-panel" className="rounded-xl border border-slate-700/60 bg-slate-900/80 p-3 backdrop-blur">
      <h2 className="mb-1 px-2 text-xs font-semibold uppercase tracking-widest text-slate-400">
        地图要素
      </h2>
      <Toggle
        checked={satelliteEnabled}
        onChange={(value) => onChange({ satelliteEnabled: value })}
        label="卫星影像"
        testId="toggle-satellite"
      />
      <div className="flex items-center justify-between px-2 pb-1 text-[11px]">
        <span className={STATUS_STYLE[status.satellite]}>{satelliteText}</span>
      </div>
      <Toggle
        checked={labelsEnabled}
        onChange={(value) => onChange({ labelsEnabled: value })}
        label="地名注记"
        testId="toggle-labels"
      />
      <div className="flex items-center justify-between px-2 pb-1 text-[11px]">
        <span className={STATUS_STYLE[status.labels]}>{labelsText}</span>
      </div>
      <Toggle
        checked={contoursEnabled}
        onChange={(value) => onChange({ contoursEnabled: value })}
        label="等高线"
        testId="toggle-contours"
      />
      <div className="flex items-center gap-2 px-2 pt-1">
        <input
          type="range"
          min={10}
          max={100}
          step={1}
          value={Math.round(contourOpacity * 100)}
          disabled={!contoursEnabled}
          aria-label="等高线不透明度"
          data-testid="contour-opacity"
          onChange={(event) => onChange({ contourOpacity: Number(event.target.value) / 100 })}
          className="h-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-slate-700 accent-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
        />
        <span className="w-9 shrink-0 text-right text-[11px] text-slate-400">
          {Math.round(contourOpacity * 100)}%
        </span>
      </div>
      <div className="flex items-center justify-between px-2 pt-1 text-[11px]">
        <span className={STATUS_STYLE[status.contours]}>{contourText}</span>
      </div>
    </div>
  );
}
