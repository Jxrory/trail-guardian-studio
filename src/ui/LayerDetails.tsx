import { useEffect, useState } from 'react';
import { POI_META, POI_TYPES } from '../domain/constants';
import type { Correction, ItineraryLeg, LayerStats, PaceSettings, Poi, Selection, TrackLayer, TrackStats } from '../domain/types';
import { estimateTravelTime, legStats, pathColorAt, pathMetaAt, pathStats, selectionStats, type PathCheckResult } from '../domain/track';
import { formatDateTime, formatDistance, formatMinutes } from '../lib/format';

interface LayerDetailsProps {
  layer: TrackLayer | null;
  stats: LayerStats | null;
  selection: Selection | null;
  canSplit: boolean;
  effectiveLocked: boolean;
  groupLocked: boolean;
  onSplit: () => void;
  onSelectAll: () => void;
  onReverse: () => void;
  onSimplify: () => void;
  onSubdivide: () => void;
  onJoin: () => void;
  onCheckPaths: () => void;
  onPathColor: (index: number, color: string) => void;
  onPathSelect: (index: number) => void;
  onPathRename: (index: number, name: string) => void;
  onPathVisible: (index: number, visible: boolean) => void;
  onPathLocked: (index: number, locked: boolean) => void;
  onPathMove: (index: number, delta: -1 | 1) => void;
  onPathLeg: (index: number, legId: string | null) => void;
  onCreateLeg: () => void;
  onLegRename: (legId: string, name: string) => void;
  onLegMove: (legId: string, delta: -1 | 1) => void;
  onLegDelete: (legId: string) => void;
  pathLockedCount: number;
  pace: PaceSettings;
  onFindGaps: () => void;
  pathCheck: PathCheckResult | null;
  onClear: () => void;
  onExport: () => void;
  onZoom: () => void;
  onCorrect: (correction: Correction) => void;
  onEditPoi: (poi: Poi) => void;
  onDeletePoi: (poi: Poi) => void;
  onLocatePoi: (poi: Poi) => void;
}

export function LayerDetails(props: LayerDetailsProps) {
  const { layer, stats } = props;
  if (!layer) {
    return (
      <div className="rounded-xl border border-slate-700/60 bg-slate-900/70 p-3 text-xs leading-5 text-slate-500">
        选择左侧的轨迹图层后，这里会显示统计、纠偏与轨迹操作。
      </div>
    );
  }
  const locked = props.effectiveLocked;
  const hasLockedPaths = props.pathLockedCount > 0;
  const renderPath = (index: number) => {
    const segment = layer.track.segments[index];
    if (!segment) return null;
    const meta = pathMetaAt(layer.track, index);
    const legId = meta?.legId && (layer.legs ?? []).some((leg) => leg.id === meta.legId) ? meta.legId : null;
    return (
      <PathRow
        key={layer.track.pathIds?.[index] ?? index}
        index={index}
        pointCount={segment.length}
        active={Boolean(
          props.selection?.layerId === layer.id &&
            props.selection.vertices.some((vertex) => vertex.segment === index),
        )}
        color={pathColorAt(layer.track, index, layer.color)}
        name={meta?.name ?? `路径 ${index + 1}`}
        visible={meta?.visible ?? true}
        pathLocked={meta?.locked ?? false}
        layerLocked={locked}
        canMoveUp={index > 0}
        canMoveDown={index < layer.track.segments.length - 1}
        stats={pathStats(layer.track, index)}
        timeMinutes={estimateTravelTime(pathStats(layer.track, index), props.pace).totalMinutes}
        legs={layer.legs ?? []}
        legId={legId}
        onSelect={() => props.onPathSelect(index)}
        onColor={(color) => props.onPathColor(index, color)}
        onRename={(name) => props.onPathRename(index, name)}
        onVisible={(visible) => props.onPathVisible(index, visible)}
        onLocked={(value) => props.onPathLocked(index, value)}
        onMove={(delta) => props.onPathMove(index, delta)}
        onLeg={(value) => props.onPathLeg(index, value)}
      />
    );
  };
  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-700/60 bg-slate-900/70 p-3">
        <div className="flex items-center justify-between">
          <h2 className="truncate text-sm font-semibold text-slate-100" title={layer.name}>
            {layer.name}
          </h2>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] ${
              locked ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'
            }`}
          >
            {layer.locked ? '已锁定' : props.groupLocked ? '组锁定' : '可编辑'}
          </span>
        </div>
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]" data-testid="layer-stats">
          <Stat label="点数" value={stats ? String(stats.pointCount) : '—'} />
          <Stat label="路径数" value={stats ? String(stats.segmentCount) : '—'} />
          <Stat label="距离" value={stats ? formatDistance(stats.distanceMeters) : '—'} />
          <Stat label="爬升" value={stats?.hasElevationData ? `${Math.round(stats.elevationGainMeters)} m` : '—'} />
          <Stat label="下降" value={stats?.hasElevationData ? `${Math.round(stats.elevationLossMeters)} m` : '—'} />
          <Stat
            label="预计耗时"
            value={stats ? formatMinutes(estimateTravelTime(stats, props.pace).totalMinutes) : '—'}
          />
          <Stat
            label="时间"
            value={
              stats?.startTime
                ? `${formatDateTime(stats.startTime)} – ${formatDateTime(stats.endTime ?? stats.startTime).slice(6)}`
                : '无时间'
            }
          />
          <Stat label="来源" value={layer.origin.kind === 'import' ? '导入' : layer.origin.kind === 'duplicate' ? '复制' : '新建'} />
        </dl>
        {layer.origin.fileName ? (
          <p className="mt-1 truncate text-[10px] text-slate-500" title={layer.origin.fileName}>
            {layer.origin.fileName}
          </p>
        ) : null}
      </div>

      {layer.track.segments.length > 0 || (layer.legs ?? []).length > 0 ? (
        <div className="rounded-xl border border-slate-700/60 bg-slate-900/70 p-3" data-testid="path-colors">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-slate-400">路径</h3>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-slate-500">{layer.track.segments.length} 条</span>
              <button
                type="button"
                data-testid="add-leg"
                onClick={props.onCreateLeg}
                className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
              >
                + 行程段
              </button>
            </div>
          </div>
          <div className="max-h-80 space-y-1 overflow-y-auto pr-1 scrollbar-thin" data-testid="path-list">
            {(layer.legs ?? []).map((leg, legIndex) => {
              const indices = layer.track.segments
                .map((_, index) => index)
                .filter((index) => pathMetaAt(layer.track, index)?.legId === leg.id);
              return (
                <div key={leg.id} className="space-y-1" data-testid={`leg-row-${leg.name}`}>
                  <LegHeader
                    leg={leg}
                    count={indices.length}
                    stats={legStats(layer, leg.id)}
                    pace={props.pace}
                    canMoveUp={legIndex > 0}
                    canMoveDown={legIndex < (layer.legs ?? []).length - 1}
                    onRename={(name) => props.onLegRename(leg.id, name)}
                    onMove={(delta) => props.onLegMove(leg.id, delta)}
                    onDelete={() => props.onLegDelete(leg.id)}
                  />
                  {indices.map((index) => renderPath(index))}
                </div>
              );
            })}
            {(() => {
              const unassigned = layer.track.segments
                .map((_, index) => index)
                .filter((index) => {
                  const legId = pathMetaAt(layer.track, index)?.legId ?? null;
                  return !legId || !(layer.legs ?? []).some((leg) => leg.id === legId);
                });
              if (unassigned.length === 0) return null;
              return (
                <div className="space-y-1">
                  {(layer.legs ?? []).length > 0 ? (
                    <p className="px-1 text-[10px] uppercase tracking-widest text-slate-500" data-testid="unassigned-paths">
                      未分配 · {unassigned.length}
                    </p>
                  ) : null}
                  {unassigned.map((index) => renderPath(index))}
                </div>
              );
            })()}
          </div>
          <p className="mt-1 text-[10px] text-slate-500">
            路径颜色仅用于网页编辑，不写入 GPX；隐藏路径仍会出现在导出默认选择中。
          </p>
        </div>
      ) : null}

      <div className="rounded-xl border border-slate-700/60 bg-slate-900/70 p-3">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-400">轨迹操作</h3>
        <div className="grid grid-cols-2 gap-1.5 text-xs">
          <Action disabled={layer.track.segments.length === 0} onClick={props.onSelectAll} title="选择活动图层全部轨迹点">
            选择整条轨迹
          </Action>
          <Action disabled={locked || !props.canSplit} onClick={props.onSplit} title="需要一个连续的选区">
            分割成新图层
          </Action>
          <Action disabled={locked || hasLockedPaths} onClick={props.onReverse}>
            反向
          </Action>
          <Action disabled={locked || hasLockedPaths} onClick={props.onSimplify}>
            简化…
          </Action>
          <Action disabled={locked || hasLockedPaths || layer.track.segments.length === 0} onClick={props.onSubdivide} title="按最大间距等分超长线段并插入插值点">
            细分长线段…
          </Action>
          <Action disabled={locked || hasLockedPaths} onClick={props.onJoin} title="只合并端点相接的路径，不插入直线">
            合并相接路径
          </Action>
          <Action onClick={props.onCheckPaths} title="检查路径数量与游离点">
            检查路径
          </Action>
          <Action onClick={props.onFindGaps} title="查找 500m 内的断点候选" disabled={layer.track.segments.length < 2}>
            查找断点
          </Action>
          <Action disabled={locked || hasLockedPaths} onClick={props.onClear} danger>
            清空轨迹
          </Action>
          <Action onClick={props.onZoom}>缩放到图层</Action>
          <Action onClick={props.onExport}>导出该图层</Action>
        </div>
        {props.pathCheck ? (
          <div
            data-testid="path-check-result"
            className={`mt-2 rounded-lg border px-2.5 py-2 text-[11px] leading-5 ${
              props.pathCheck.pathCount === 1 && props.pathCheck.orphanPointCount === 0 && props.pathCheck.forkCount === 0
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            <p className="font-medium">
              {props.pathCheck.pathCount === 1 && props.pathCheck.orphanPointCount === 0 && props.pathCheck.forkCount === 0
                ? '路径完整：只有一条路径'
                : `存在 ${props.pathCheck.pathCount} 条路径${props.pathCheck.orphanPointCount > 0 ? `、${props.pathCheck.orphanPointCount} 个游离点` : ''}`}
            </p>
            <p className="text-[10px] opacity-80">
              路径数 {props.pathCheck.pathCount} · 游离点 {props.pathCheck.orphanPointCount}
              {props.pathCheck.pathCount > 1 ? ` · 独立路径 ${props.pathCheck.independentPathCount}` : ''}
              {props.pathCheck.overlapCount > 0 ? ` · 重合路径 ${props.pathCheck.overlapCount} 处` : ''}
              {props.pathCheck.gapCount > 0
                ? ` · 相近端点 ${props.pathCheck.gapCount} 处（最大 ${Math.round(props.pathCheck.maxGapMeters)} m）`
                : ''}
              {props.pathCheck.forkCount > 0 ? ` · 分叉路径 ${props.pathCheck.forkCount} 条` : ''}
            </p>
          </div>
        ) : null}
        {props.selection ? (
          (() => {
            const selected = selectionStats(layer.track, props.selection);
            return (
              <p className="mt-2 text-[11px] text-slate-500">
                已选 {props.selection.vertices.length} 个点 · {formatDistance(selected.distanceMeters)}
                {selected.hasElevationData ? ` · 爬升 ${Math.round(selected.elevationGainMeters)} m` : ''}
                {' '}· ≈ {formatMinutes(estimateTravelTime(selected, props.pace).totalMinutes)}；
                Delete 删除，Ctrl/Cmd+C 复制选段。
              </p>
            );
          })()
        ) : null}
        <p className="mt-2 text-[10px] leading-4 text-slate-500">
          双击轨迹线，或用「加点」工具点击线段，都能在线路上插入轨迹点。
        </p>
      </div>

      <div className="rounded-xl border border-slate-700/60 bg-slate-900/70 p-3">
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-400">坐标纠偏</h3>
        <p className="mb-2 text-[11px] leading-5 text-slate-500">
          当前：{layer.origin.correction === 'none' ? '未纠偏（按 WGS84）' : layer.origin.correction === 'gcj02' ? 'GCJ-02 → WGS84' : 'BD-09 → WGS84'}
        </p>
        <div className="flex gap-1.5 text-[11px]">
          <Action
            disabled={layer.origin.correction !== 'none' || locked || hasLockedPaths}
            onClick={() => {
              if (window.confirm('将按 GCJ-02 → WGS84 纠偏整个图层，可撤销。继续吗？')) props.onCorrect('gcj02');
            }}
          >
            GCJ-02 纠偏
          </Action>
          <Action
            disabled={layer.origin.correction !== 'none' || locked || hasLockedPaths}
            onClick={() => {
              if (window.confirm('将按 BD-09 → WGS84 纠偏整个图层，可撤销。继续吗？')) props.onCorrect('bd09');
            }}
          >
            BD-09 纠偏
          </Action>
          {locked ? (
            <span className="self-center text-slate-500">解锁后才能纠偏。</span>
          ) : layer.origin.correction !== 'none' ? (
            <span className="self-center text-slate-500">如需重新纠偏，先撤销上一次操作。</span>
          ) : null}
        </div>
      </div>

      <div className="rounded-xl border border-slate-700/60 bg-slate-900/70 p-3">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-widest text-slate-400">标注点</h3>
          <span className="text-[11px] text-slate-500">{layer.pois.length}</span>
        </div>
        {layer.pois.length === 0 ? (
          <p className="text-[11px] text-slate-500">该图层还没有标注点。选择“标注点”工具后点击地图新增。</p>
        ) : (
          <div className="max-h-64 space-y-2 overflow-y-auto scrollbar-thin">
            {POI_TYPES.map((type) => {
              const pois = layer.pois.filter((poi) => poi.type === type);
              if (pois.length === 0) return null;
              return (
                <div key={type}>
                  <p className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-widest text-slate-500">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: POI_META[type].color }}
                    />
                    {POI_META[type].label}
                  </p>
                  {pois.map((poi) => (
                    <div
                      key={poi.id}
                      className="flex items-center gap-1 rounded px-1 py-1 text-[11px] hover:bg-slate-800/60"
                    >
                      <button
                        type="button"
                        className="min-w-0 flex-1 truncate text-left text-slate-300"
                        title={`${poi.name}${poi.desc ? ` · ${poi.desc}` : ''}`}
                        onClick={() => props.onLocatePoi(poi)}
                      >
                        {poi.name}
                      </button>
                      <button
                        type="button"
                        className="text-slate-400 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                        title="编辑标注点"
                        disabled={locked}
                        onClick={() => props.onEditPoi(poi)}
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        className="text-slate-400 hover:text-rose-300"
                        title="删除标注点"
                        disabled={locked}
                        onClick={() => props.onDeletePoi(poi)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function LegHeader({
  leg,
  count,
  stats,
  pace,
  canMoveUp,
  canMoveDown,
  onRename,
  onMove,
  onDelete,
}: {
  leg: ItineraryLeg;
  count: number;
  stats: TrackStats;
  pace: PaceSettings;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onRename: (name: string) => void;
  onMove: (delta: -1 | 1) => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState(leg.name);
  const [editing, setEditing] = useState(false);
  useEffect(() => setDraft(leg.name), [leg.name]);
  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== leg.name) onRename(trimmed);
    else setDraft(leg.name);
    setEditing(false);
  };
  return (
    <div className="flex items-center gap-1 rounded bg-slate-800/70 px-1.5 py-1 text-[11px] text-slate-300">
      {editing ? (
        <input
          autoFocus
          data-testid="leg-name-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
            if (event.key === 'Escape') {
              setDraft(leg.name);
              setEditing(false);
            }
          }}
          className="min-w-0 flex-1 rounded border border-slate-600 bg-slate-950 px-1 py-0.5 text-slate-100 outline-none"
        />
      ) : (
        <span
          data-testid="leg-name"
          className="min-w-0 flex-1 cursor-text truncate font-medium"
          title={leg.name}
          onDoubleClick={() => setEditing(true)}
        >
          {leg.name}
        </span>
      )}
      <span className="text-[10px] text-slate-500">{count} 条</span>
      <button
        type="button"
        aria-label="行程段上移"
        disabled={!canMoveUp}
        onClick={() => onMove(-1)}
        className="rounded px-1 text-slate-400 hover:bg-slate-700/60 disabled:opacity-25"
      >
        ↑
      </button>
      <button
        type="button"
        aria-label="行程段下移"
        disabled={!canMoveDown}
        onClick={() => onMove(1)}
        className="rounded px-1 text-slate-400 hover:bg-slate-700/60 disabled:opacity-25"
      >
        ↓
      </button>
      <button
        type="button"
        aria-label="删除行程段"
        onClick={onDelete}
        className="rounded px-1 text-rose-300 hover:bg-rose-500/10"
      >
        🗑
      </button>
      <span className="ml-auto text-[10px] text-slate-500">
        {formatDistance(stats.distanceMeters)} ·{' '}
        {stats.hasElevationData ? `↑${Math.round(stats.elevationGainMeters)}m` : '↑—'} · ≈
        {formatMinutes(estimateTravelTime(stats, pace).totalMinutes)}
      </span>
    </div>
  );
}

function PathRow({
  index,
  pointCount,
  active,
  color,
  name,
  visible,
  pathLocked,
  layerLocked,
  canMoveUp,
  canMoveDown,
  stats,
  timeMinutes,
  legs,
  legId,
  onSelect,
  onColor,
  onRename,
  onVisible,
  onLocked,
  onMove,
  onLeg,
}: {
  index: number;
  pointCount: number;
  active: boolean;
  color: string;
  name: string;
  visible: boolean;
  pathLocked: boolean;
  layerLocked: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  stats: TrackStats;
  timeMinutes: number;
  legs: ItineraryLeg[];
  legId: string | null;
  onSelect: () => void;
  onColor: (color: string) => void;
  onRename: (name: string) => void;
  onVisible: (visible: boolean) => void;
  onLocked: (locked: boolean) => void;
  onMove: (delta: -1 | 1) => void;
  onLeg: (legId: string | null) => void;
}) {
  const [draftName, setDraftName] = useState(name);
  useEffect(() => setDraftName(name), [name]);

  const commitName = () => {
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== name) onRename(trimmed);
    else setDraftName(name);
  };

  return (
    <div
      data-testid={`path-row-${index}`}
      className={`rounded border px-1.5 py-1 text-[11px] transition ${
        active ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-slate-800 bg-slate-950/40 hover:bg-slate-800/40'
      }`}
      onClick={onSelect}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <input
          type="color"
          data-testid={`path-color-${index}`}
          aria-label={`路径 ${index + 1} 颜色`}
          value={color}
          disabled={layerLocked}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => onColor(event.target.value)}
          className="h-4 w-4 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0 disabled:cursor-not-allowed"
        />
        <input
          data-testid={`path-name-${index}`}
          value={draftName}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => setDraftName(event.target.value)}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              setDraftName(name);
              event.currentTarget.blur();
            }
          }}
          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-slate-200 outline-none hover:border-slate-700 focus:border-emerald-500"
          aria-label={`路径 ${index + 1} 名称`}
        />
        <span className="shrink-0 text-[10px] text-slate-500">{pointCount} 点</span>
      </div>
      <div className="mt-1 flex min-w-0 items-center gap-1 text-[10px] text-slate-500">
        <button
          type="button"
          data-testid={`path-visible-${index}`}
          aria-label={visible ? '隐藏路径' : '显示路径'}
          title={visible ? '隐藏路径' : '显示路径'}
          onClick={(event) => {
            event.stopPropagation();
            onVisible(!visible);
          }}
          className={`rounded px-1 ${visible ? 'text-slate-300 hover:bg-slate-700/60' : 'text-slate-600 hover:bg-slate-700/60'}`}
        >
          {visible ? '◉' : '○'}
        </button>
        <button
          type="button"
          data-testid={`path-lock-${index}`}
          aria-label={pathLocked ? '解锁路径' : '锁定路径'}
          title={pathLocked ? '解锁路径' : '锁定路径'}
          onClick={(event) => {
            event.stopPropagation();
            onLocked(!pathLocked);
          }}
          className={`rounded px-1 ${pathLocked ? 'text-amber-300 hover:bg-slate-700/60' : 'text-slate-600 hover:bg-slate-700/60'}`}
        >
          {pathLocked ? '🔒' : '🔓'}
        </button>
        <select
          data-testid={`path-leg-${index}`}
          value={legId ?? ''}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => onLeg(event.target.value || null)}
          aria-label={`路径 ${index + 1} 所属行程段`}
          className="max-w-24 rounded border border-slate-700 bg-slate-950 px-1 py-0 text-[10px] text-slate-300"
        >
          <option value="">未分配</option>
          {legs.map((leg) => (
            <option key={leg.id} value={leg.id}>
              {leg.name}
            </option>
          ))}
        </select>
        <span className="min-w-0 flex-1" />
        <button
          type="button"
          data-testid={`path-up-${index}`}
          aria-label="路径上移"
          disabled={!canMoveUp}
          onClick={(event) => {
            event.stopPropagation();
            onMove(-1);
          }}
          className="rounded px-1 text-slate-400 hover:bg-slate-700/60 disabled:opacity-25"
        >
          ↑
        </button>
        <button
          type="button"
          data-testid={`path-down-${index}`}
          aria-label="路径下移"
          disabled={!canMoveDown}
          onClick={(event) => {
            event.stopPropagation();
            onMove(1);
          }}
          className="rounded px-1 text-slate-400 hover:bg-slate-700/60 disabled:opacity-25"
        >
          ↓
        </button>
      </div>
      <p className="mt-1 truncate pl-6 text-[10px] text-slate-500" data-testid={`path-stats-${index}`}>
        {formatDistance(stats.distanceMeters)} · 爬升{' '}
        {stats.hasElevationData ? `${Math.round(stats.elevationGainMeters)} m` : '—'} · ≈{' '}
        {formatMinutes(timeMinutes)}
      </p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="text-slate-500">{label}</dt>
      <dd className="truncate text-right font-mono text-slate-200">{value}</dd>
    </>
  );
}

function Action({
  children,
  onClick,
  disabled,
  danger,
  title,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md border px-2 py-1.5 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
        danger
          ? 'border-rose-500/30 text-rose-300 hover:bg-rose-500/10'
          : 'border-slate-700 text-slate-300 hover:bg-slate-800'
      }`}
    >
      {children}
    </button>
  );
}
