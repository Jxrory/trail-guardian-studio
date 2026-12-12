import { useMemo, useState } from 'react';
import { documentStats } from '../domain/document';
import { estimateTravelTime } from '../domain/track';
import type { PaceSettings, PlanDocument } from '../domain/types';
import { formatDistance, formatMinutes } from '../lib/format';

interface PlanSummaryProps {
  doc: PlanDocument;
  pace: PaceSettings;
  onOpenPace: () => void;
}

export function PlanSummary({ doc, pace, onOpenPace }: PlanSummaryProps) {
  const [includeLocked, setIncludeLocked] = useState(false);
  const stats = useMemo(
    () => documentStats(doc, includeLocked),
    [doc.layers, doc.groups, includeLocked],
  );
  const estimate = estimateTravelTime(stats, pace);

  return (
    <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3" data-testid="plan-summary">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-emerald-300">计划统计</h2>
        <button
          type="button"
          data-testid="pace-settings"
          onClick={onOpenPace}
          className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
          title="设置速度、爬升速率与休息时间"
        >
          配速设置
        </button>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
        <Summary label="距离" value={formatDistance(stats.distanceMeters)} testId="plan-distance" />
        <Summary label="预估耗时" value={formatMinutes(estimate.totalMinutes)} testId="plan-time" />
        <Summary label="爬升" value={stats.hasElevationData ? `${Math.round(stats.elevationGainMeters)} m` : '—'} testId="plan-ascent" />
        <Summary label="下降" value={stats.hasElevationData ? `${Math.round(stats.elevationLossMeters)} m` : '—'} testId="plan-descent" />
      </dl>
      <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-slate-400">
        <span>{includeLocked ? '含锁定参考图层' : '不含参考图层'}</span>
        <label className="flex cursor-pointer items-center gap-1">
          <input
            type="checkbox"
            checked={includeLocked}
            data-testid="include-locked-stats"
            onChange={(event) => setIncludeLocked(event.target.checked)}
            className="h-3 w-3 accent-emerald-500"
          />
          包含锁定图层
        </label>
      </div>
      <p className="mt-1 text-[10px] text-slate-500">
        {pace.speedKmh} km/h · 爬升 {pace.ascentMetersPerHour} m/h · 休息 {pace.breakMinutes} 分钟
        {stats.hasElevationData ? '' : ' · 海拔数据不足，仅按距离估算'}
      </p>
    </div>
  );
}

function Summary({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className="text-right font-medium text-slate-200" data-testid={testId}>
        {value}
      </dd>
    </>
  );
}
