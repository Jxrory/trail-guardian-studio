import { findPathGaps, pathMetaAt, type PathGap } from '../domain/track';
import type { TrackLayer } from '../domain/types';

interface GapDialogProps {
  layer: TrackLayer;
  onClose: () => void;
  onPreview: (gap: PathGap) => void;
}

function formatGap(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(2)} km`;
}

export function GapDialog({ layer, onClose, onPreview }: GapDialogProps) {
  const gaps = findPathGaps(layer.track, 500);
  const nameAt = (index: number) => pathMetaAt(layer.track, index)?.name ?? `路径 ${index + 1}`;

  return (
    <div className="fixed inset-0 z-[1000] grid place-items-center bg-slate-950/70 p-4" data-testid="gap-dialog">
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl scrollbar-thin">
        <div className="mb-3 flex items-start justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">查找断点</h2>
            <p className="mt-1 text-[11px] text-slate-500">列出 500 m 以内的开放端点，点击后在主地图预览并确认连接。</p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-800" aria-label="关闭查找断点">
            ✕
          </button>
        </div>
        {gaps.length === 0 ? (
          <p className="rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-6 text-center text-xs text-slate-500">
            没有 500 m 以内的断点候选
          </p>
        ) : (
          <div className="space-y-2">
            {gaps.map((gap, index) => (
              <div
                key={`${gap.fromPath}-${gap.fromEnd}-${gap.toPath}-${gap.toEnd}`}
                data-testid={`gap-row-${index}`}
                className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs text-slate-300"
              >
                <span className="min-w-0 flex-1 truncate">
                  {nameAt(gap.fromPath)} {gap.fromEnd === 'start' ? '头部' : '尾部'} ↔ {nameAt(gap.toPath)}{' '}
                  {gap.toEnd === 'start' ? '头部' : '尾部'}
                </span>
                <span className="shrink-0 text-slate-500">{formatGap(gap.distanceMeters)}</span>
                <button
                  type="button"
                  data-testid={`gap-preview-${index}`}
                  onClick={() => onPreview(gap)}
                  className="shrink-0 rounded bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/25"
                >
                  预览连接
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
