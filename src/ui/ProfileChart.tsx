import { useMemo, useRef, useState } from 'react';
import type { Selection } from '../domain/types';
import type { ProfilePoint, ProfileSegment } from '../domain/track';

interface ProfileChartProps {
  profile: ProfileSegment[];
  selection: Selection | null;
  onBrush: (segment: number, start: number, end: number) => void;
  onLocate: (lat: number, lng: number) => void;
  onDeleteSelection: () => void;
}

const WIDTH = 1000;
const HEIGHT = 150;
const PADDING = { left: 34, right: 12, top: 12, bottom: 22 };

function timeLabel(millis: number | null): string {
  if (millis === null) return '无时间';
  return new Date(millis).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

export function ProfileChart({ profile, selection, onBrush, onLocate, onDeleteSelection }: ProfileChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [brush, setBrush] = useState<{ start: number; end: number } | null>(null);
  const [hover, setHover] = useState<{ point: ProfilePoint; segment: number; index: number } | null>(null);

  const details = useMemo(() => {
    const points = profile.flatMap((segment) => segment.points);
    const elevations = points.map((point) => point.ele).filter((ele): ele is number => ele !== null);
    const totalDistance = points.length > 0 ? points[points.length - 1].distance : 0;
    const min = elevations.length > 0 ? Math.min(...elevations) : 0;
    const max = elevations.length > 0 ? Math.max(...elevations) : 1;
    return { points, totalDistance, min, max, hasEle: elevations.length > 0 };
  }, [profile]);

  const innerWidth = WIDTH - PADDING.left - PADDING.right;
  const innerHeight = HEIGHT - PADDING.top - PADDING.bottom;

  const xFor = (distance: number) =>
    PADDING.left + (details.totalDistance > 0 ? distance / details.totalDistance : 0) * innerWidth;
  const yFor = (ele: number) =>
    PADDING.top + (1 - (ele - details.min) / Math.max(1, details.max - details.min)) * innerHeight;

  const nearest = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg || details.points.length === 0) return null;
    const rect = svg.getBoundingClientRect();
    const ratio = (clientX - rect.left) / rect.width;
    const targetDistance = Math.max(0, Math.min(1, (ratio * WIDTH - PADDING.left) / innerWidth)) * details.totalDistance;
    let best: { point: ProfilePoint; segment: number; index: number; delta: number } | null = null;
    for (let segmentIndex = 0; segmentIndex < profile.length; segmentIndex += 1) {
      const segment = profile[segmentIndex];
      for (let index = 0; index < segment.points.length; index += 1) {
        const point = segment.points[index];
        const delta = Math.abs(point.distance - targetDistance);
        if (!best || delta < best.delta) best = { point, segment: segmentIndex, index, delta };
      }
    }
    return best;
  };

  const selectedKeys = new Set(
    selection?.vertices.map((vertex) => `${vertex.segment}:${vertex.index}`) ?? [],
  );

  if (details.points.length === 0) {
    return (
      <div className="grid h-[150px] place-items-center rounded-lg border border-slate-800 bg-slate-950/60 text-xs text-slate-500">
        活动图层还没有轨迹
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
      <div className="mb-1 flex items-center justify-between px-1 text-[11px] text-slate-400">
        <span>高程剖面</span>
        <span className="font-mono">
          {details.hasEle ? `${Math.round(details.min)}–${Math.round(details.max)} m` : '无高程数据'}
        </span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="h-[150px] w-full cursor-crosshair select-none"
        data-testid="profile-chart"
        onPointerDown={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
          setBrush({ start: x, end: x });
        }}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (brush) {
            const x = ((event.clientX - rect.left) / rect.width) * WIDTH;
            setBrush({ ...brush, end: x });
          }
          const hit = nearest(event.clientX);
          if (hit) setHover(hit);
        }}
        onPointerLeave={() => {
          setHover(null);
          setBrush(null);
        }}
        onPointerUp={(event) => {
          if (!brush) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const xEnd = ((event.clientX - rect.left) / rect.width) * WIDTH;
          const startX = Math.min(brush.start, xEnd);
          const endX = Math.max(brush.start, xEnd);
          setBrush(null);
          if (endX - startX < 4) {
            const hit = nearest(event.clientX);
            if (hit) onLocate(hit.point.lat, hit.point.lng);
            return;
          }
          const left = nearest(rect.left + (startX / WIDTH) * rect.width);
          const right = nearest(rect.left + (endX / WIDTH) * rect.width);
          if (left && right && left.segment === right.segment) {
            const start = Math.min(left.index, right.index);
            const end = Math.max(left.index, right.index);
            onBrush(left.segment, start, end);
          }
        }}
      >
        <rect x={0} y={0} width={WIDTH} height={HEIGHT} fill="transparent" />
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = PADDING.top + ratio * innerHeight;
          const ele = details.max - ratio * (details.max - details.min);
          return (
            <g key={ratio}>
              <line x1={PADDING.left} x2={WIDTH - PADDING.right} y1={y} y2={y} stroke="rgba(148,163,184,0.16)" />
              {details.hasEle ? (
                <text x={PADDING.left - 6} y={y + 3} textAnchor="end" fontSize="9" fill="#64748B">
                  {Math.round(ele)}
                </text>
              ) : null}
            </g>
          );
        })}
        {profile.map((segment, segmentIndex) => {
          const runs: ProfilePoint[][] = [];
          let current: ProfilePoint[] = [];
          for (const point of segment.points) {
            if (point.ele === null) {
              if (current.length > 1) runs.push(current);
              current = [];
            } else {
              current.push(point);
            }
          }
          if (current.length > 1) runs.push(current);
          return runs.map((run, runIndex) => (
            <polyline
              key={`${segmentIndex}-${runIndex}`}
              points={run.map((point) => `${xFor(point.distance)},${yFor(point.ele ?? details.min)}`).join(' ')}
              fill="none"
              stroke="#34D399"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
          ));
        })}
        {profile.map((segment, segmentIndex) =>
          segment.points.map((point, index) => {
            const selected = selectedKeys.has(`${segmentIndex}:${index}`);
            if (!selected) return null;
            return (
              <circle
                key={`sel-${segmentIndex}-${index}`}
                cx={xFor(point.distance)}
                cy={yFor(point.ele ?? details.min)}
                r={3}
                fill="#F8FAFC"
              />
            );
          }),
        )}
        {brush ? (
          <rect
            x={Math.min(brush.start, brush.end)}
            y={PADDING.top}
            width={Math.abs(brush.end - brush.start)}
            height={innerHeight}
            fill="rgba(52,211,153,0.18)"
            stroke="rgba(52,211,153,0.8)"
          />
        ) : null}
        {hover ? (
          <circle
            cx={xFor(hover.point.distance)}
            cy={yFor(hover.point.ele ?? details.min)}
            r={3.5}
            fill="#FBBF24"
          />
        ) : null}
        <text x={PADDING.left} y={HEIGHT - 6} fontSize="9" fill="#64748B">
          0 km
        </text>
        <text x={WIDTH - PADDING.right} y={HEIGHT - 6} fontSize="9" fill="#64748B" textAnchor="end">
          {(details.totalDistance / 1000).toFixed(1)} km
        </text>
      </svg>
      <div className="flex items-center justify-between px-1 text-[11px] text-slate-400">
        <span>
          {hover
            ? `${(hover.point.distance / 1000).toFixed(2)} km · ${hover.point.ele ?? '—'} m · ${timeLabel(hover.point.time)}`
            : details.hasEle
              ? '拖动选择区间，点击定位地图'
              : '部分或全部轨迹点缺少海拔'}
        </span>
        {selection && selection.vertices.length > 0 ? (
          <span className="flex items-center gap-2">
            <span className="text-emerald-300">已选 {selection.vertices.length} 点</span>
            <button
              type="button"
              onClick={onDeleteSelection}
              className="rounded border border-rose-500/40 px-2 py-0.5 text-rose-300 hover:bg-rose-500/10"
            >
              删除
            </button>
          </span>
        ) : null}
      </div>
    </div>
  );
}
