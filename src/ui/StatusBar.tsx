import { formatCoordinate } from '../lib/format';
import type { DependencyStatus } from '../domain/types';
import { dependencyLabel } from '../map/MapView';

interface StatusBarProps {
  coords: { lat: number; lng: number } | null;
  zoom: number;
  status: DependencyStatus;
  saveState: 'saved' | 'saving' | 'failed' | 'idle';
  message?: string | null;
}

const SAVE_LABEL = {
  saved: '已保存',
  saving: '保存中…',
  failed: '保存失败',
  idle: '未保存',
};

export function StatusBar({ coords, zoom, status, saveState, message }: StatusBarProps) {
  const labels = dependencyLabel(status);
  return (
    <footer className="flex h-8 shrink-0 items-center gap-4 overflow-hidden border-t border-slate-800 bg-slate-950/90 px-3 text-[11px] text-slate-400">
      <span data-testid="cursor-coords" className="font-mono">
        {coords ? `${formatCoordinate(coords.lat)}, ${formatCoordinate(coords.lng)}` : '—, —'}
      </span>
      <span className="text-slate-600">|</span>
      <span>缩放 {zoom.toFixed(1)}</span>
      <span className="text-slate-600">|</span>
      <span>{labels.satellite}</span>
      <span>{labels.labels}</span>
      <span>{labels.contours}</span>
      <span className="ml-auto flex items-center gap-2">
        {message ? <span className="max-w-[420px] truncate text-amber-300">{message}</span> : null}
        <span
          className={
            saveState === 'failed'
              ? 'text-rose-300'
              : saveState === 'saving'
                ? 'text-amber-300'
                : 'text-emerald-300'
          }
        >
          {SAVE_LABEL[saveState]}
        </span>
      </span>
    </footer>
  );
}
