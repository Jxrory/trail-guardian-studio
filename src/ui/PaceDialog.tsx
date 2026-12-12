import { useState } from 'react';
import type { PaceSettings } from '../domain/types';

interface PaceDialogProps {
  pace: PaceSettings;
  onSave: (pace: PaceSettings) => void;
  onClose: () => void;
}

export function PaceDialog({ pace, onSave, onClose }: PaceDialogProps) {
  const [speed, setSpeed] = useState(String(pace.speedKmh));
  const [ascent, setAscent] = useState(String(pace.ascentMetersPerHour));
  const [rest, setRest] = useState(String(pace.breakMinutes));

  const save = () => {
    onSave({
      speedKmh: Math.min(10, Math.max(1, Number(speed) || 4)),
      ascentMetersPerHour: Math.min(2000, Math.max(100, Number(ascent) || 400)),
      breakMinutes: Math.min(120, Math.max(0, Number(rest) || 0)),
    });
  };

  return (
    <div className="fixed inset-0 z-[1000] grid place-items-center bg-slate-950/70 p-4" data-testid="pace-dialog">
      <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl">
        <div className="mb-3 flex items-start justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">配速设置</h2>
            <p className="mt-1 text-[11px] text-slate-500">用于整份计划的耗时估算，保存在本机。</p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-800" aria-label="关闭配速设置">
            ✕
          </button>
        </div>
        <div className="space-y-3 text-xs text-slate-300">
          <Field label="平地速度（km/h）" testId="pace-speed" value={speed} min={1} max={10} onChange={setSpeed} />
          <Field label="爬升速率（m/h）" testId="pace-ascent" value={ascent} min={100} max={2000} onChange={setAscent} />
          <Field label="休息时间（分钟）" testId="pace-rest" value={rest} min={0} max={120} onChange={setRest} />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
            取消
          </button>
          <button
            type="button"
            data-testid="pace-save"
            onClick={save}
            className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  testId,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  testId: string;
  value: string;
  min: number;
  max: number;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <input
        type="number"
        data-testid={testId}
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-right text-slate-100 outline-none focus:border-emerald-500"
      />
    </label>
  );
}
