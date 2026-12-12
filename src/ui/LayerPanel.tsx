import { useEffect, useMemo, useState } from 'react';
import { effectiveLayerLocked, groupStats } from '../domain/document';
import type { LayerGroup, PaceSettings, PlanDocument, TrackLayer } from '../domain/types';
import { estimateTravelTime } from '../domain/track';
import { formatDistance, formatMinutes } from '../lib/format';

interface LayerPanelProps {
  doc: PlanDocument;
  pace: PaceSettings;
  onSelect: (layerId: string) => void;
  onToggleVisible: (layerId: string) => void;
  onToggleLocked: (layerId: string) => void;
  onOpacity: (layerId: string, opacity: number) => void;
  onRename: (layerId: string, name: string) => void;
  onColor: (layerId: string, color: string) => void;
  onDuplicate: (layerId: string) => void;
  onDelete: (layerId: string) => void;
  onZoom: (layerId: string) => void;
  onExport: (layerId: string) => void;
  onReorder: (layerId: string, targetIndex: number) => void;
  onNewLayer: () => void;
  onImport: () => void;
  onCreateGroup: () => void;
  onGroupRename: (groupId: string, name: string) => void;
  onGroupCollapsed: (groupId: string, collapsed: boolean) => void;
  onGroupVisible: (groupId: string, visible: boolean) => void;
  onGroupLocked: (groupId: string, locked: boolean) => void;
  onGroupOpacity: (groupId: string, opacity: number) => void;
  onGroupDelete: (groupId: string, deleteLayers: boolean) => void;
  onMoveLayerToGroup: (layerId: string, groupId: string | null) => void;
  onBatchVisible: (layerIds: string[], visible: boolean) => void;
  onBatchLocked: (layerIds: string[], locked: boolean) => void;
  onBatchDelete: (layerIds: string[]) => void;
  onBatchMoveToGroup: (layerIds: string[], groupId: string | null) => void;
}

function pointCount(layer: TrackLayer): number {
  return layer.track.segments.reduce((total, segment) => total + segment.length, 0);
}

function matchesQuery(layer: TrackLayer, query: string): boolean {
  if (!query) return true;
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return (
    layer.name.toLowerCase().includes(needle) ||
    (layer.origin.fileName ?? '').toLowerCase().includes(needle)
  );
}

export function LayerPanel(props: LayerPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupDraft, setGroupDraft] = useState('');
  const [groupDelete, setGroupDelete] = useState<{ group: LayerGroup; layerCount: number } | null>(null);
  const [deleteMembers, setDeleteMembers] = useState(false);

  const groups = props.doc.groups ?? [];
  const searching = Boolean(query.trim());

  useEffect(() => {
    setSelectedIds((current) => current.filter((id) => props.doc.layers.some((layer) => layer.id === id)));
  }, [props.doc.layers]);

  const sections = useMemo(() => {
    const knownGroupIds = new Set(groups.map((group) => group.id));
    const layersForGroup = (group: LayerGroup) => {
      const groupMatches = Boolean(
        query.trim() && group.name.toLowerCase().includes(query.trim().toLowerCase()),
      );
      return props.doc.layers.filter(
        (layer) => layer.groupId === group.id && (groupMatches || matchesQuery(layer, query)),
      );
    };
    const grouped = groups
      .map((group) => ({ group, layers: layersForGroup(group) }))
      .filter((section) => !searching || section.layers.length > 0);
    const ungrouped = props.doc.layers.filter((layer) => {
      const groupId = layer.groupId && knownGroupIds.has(layer.groupId) ? layer.groupId : null;
      return !groupId && matchesQuery(layer, query);
    });
    return { grouped, ungrouped };
  }, [groups, props.doc.layers, query, searching]);

  const flatLayerIds = useMemo(
    () => [...sections.grouped.flatMap((section) => section.layers), ...sections.ungrouped].map(
      (layer) => layer.id,
    ),
    [sections],
  );

  const toggleSelected = (layerId: string, additive: boolean, range: boolean) => {
    setSelectedIds((current) => {
      if (range && lastClickedId) {
        const from = flatLayerIds.indexOf(lastClickedId);
        const to = flatLayerIds.indexOf(layerId);
        if (from >= 0 && to >= 0) {
          const [start, end] = from <= to ? [from, to] : [to, from];
          const rangeIds = flatLayerIds.slice(start, end + 1);
          return additive ? [...new Set([...current, ...rangeIds])] : rangeIds;
        }
      }
      if (!additive) return [layerId];
      return current.includes(layerId)
        ? current.filter((id) => id !== layerId)
        : [...current, layerId];
    });
    setLastClickedId(layerId);
  };

  const handleLayerClick = (layerId: string, event: React.MouseEvent) => {
    props.onSelect(layerId);
    toggleSelected(
      layerId,
      Boolean(event.ctrlKey || event.metaKey),
      Boolean(event.shiftKey),
    );
  };

  const allSelected = selectedIds.length > 1;
  const batchLayerIds = selectedIds.filter((id) => props.doc.layers.some((layer) => layer.id === id));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-400">图层</h2>
          <span className="text-[11px] text-slate-500">{props.doc.layers.length}</span>
        </div>
        <button
          type="button"
          onClick={props.onCreateGroup}
          className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
          title="新建图层组"
        >
          + 组
        </button>
      </div>

      <div className="border-b border-slate-800 px-2 py-1.5">
        <input
          value={query}
          data-testid="layer-search"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索图层名或来源文件"
          className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 outline-none focus:border-emerald-500"
        />
      </div>

      {allSelected ? (
        <div className="border-b border-slate-800 bg-slate-900/80 px-2 py-1.5 text-[10px] text-slate-300" data-testid="batch-bar">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-slate-400">已选 {batchLayerIds.length}</span>
            <BatchButton onClick={() => props.onBatchVisible(batchLayerIds, true)}>显示</BatchButton>
            <BatchButton onClick={() => props.onBatchVisible(batchLayerIds, false)}>隐藏</BatchButton>
            <BatchButton onClick={() => props.onBatchLocked(batchLayerIds, true)}>锁定</BatchButton>
            <BatchButton onClick={() => props.onBatchLocked(batchLayerIds, false)}>解锁</BatchButton>
            <select
              data-testid="batch-group"
              defaultValue=""
              onChange={(event) => {
                if (!event.target.value) return;
                props.onBatchMoveToGroup(
                  batchLayerIds,
                  event.target.value === '__ungrouped' ? null : event.target.value,
                );
                event.target.value = '';
              }}
              className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px] text-slate-300"
            >
              <option value="">移入组…</option>
              <option value="__ungrouped">未分组</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))}
            </select>
            <BatchButton danger onClick={() => props.onBatchDelete(batchLayerIds)}>
              删除
            </BatchButton>
            <BatchButton onClick={() => setSelectedIds([])}>清除选择</BatchButton>
          </div>
        </div>
      ) : null}

      <div
        data-testid="layer-list"
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden scrollbar-thin"
      >
        {props.doc.layers.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <div className="text-2xl opacity-40">▦</div>
            <p className="text-sm text-slate-400">还没有轨迹图层</p>
            <p className="text-xs leading-5 text-slate-500">导入 GPX/KML，或新建一个空图层开始绘制。</p>
          </div>
        ) : (
          <>
            {sections.grouped.map(({ group, layers }) => (
              <GroupHeader
                key={group.id}
                group={group}
                layerCount={layers.length}
                stats={groupStats(props.doc, group.id)}
                pace={props.pace}
                hasLockedMembers={layers.some((layer) => effectiveLayerLocked(props.doc, layer))}
                collapsed={group.collapsed && !searching}
                editing={editingGroupId === group.id}
                draft={groupDraft}
                onDraft={setGroupDraft}
                onStartEdit={() => {
                  setEditingGroupId(group.id);
                  setGroupDraft(group.name);
                }}
                onCommitEdit={() => {
                  if (groupDraft.trim() && groupDraft.trim() !== group.name) {
                    props.onGroupRename(group.id, groupDraft.trim());
                  }
                  setEditingGroupId(null);
                }}
                onCancelEdit={() => setEditingGroupId(null)}
                onCollapsed={() => props.onGroupCollapsed(group.id, !group.collapsed)}
                onVisible={() => props.onGroupVisible(group.id, !group.visible)}
                onLocked={() => props.onGroupLocked(group.id, !group.locked)}
                onOpacity={(opacity) => props.onGroupOpacity(group.id, opacity)}
                onDelete={() => {
                  setDeleteMembers(false);
                  setGroupDelete({ group, layerCount: layers.length });
                }}
                onDropLayer={() => {
                  if (draggingId) props.onMoveLayerToGroup(draggingId, group.id);
                  setDraggingId(null);
                }}
              />
            ))}
            {sections.grouped.map(({ group, layers }) =>
              group.collapsed && !searching ? null : (
                <div key={`${group.id}-layers`}>
                  {layers.map((layer) => (
                    <LayerRow
                      key={layer.id}
                      layer={layer}
                      index={props.doc.layers.findIndex((item) => item.id === layer.id)}
                      group={group}
                      active={layer.id === props.doc.activeLayerId}
                      selected={selectedIds.includes(layer.id)}
                      editing={editingId === layer.id}
                      draft={draftName}
                      dragging={draggingId === layer.id}
                      onDraft={setDraftName}
                      onStartEdit={() => {
                        setEditingId(layer.id);
                        setDraftName(layer.name);
                      }}
                      onCommitEdit={() => {
                        if (draftName.trim()) props.onRename(layer.id, draftName);
                        setEditingId(null);
                      }}
                      onCancelEdit={() => setEditingId(null)}
                      onClick={(event) => handleLayerClick(layer.id, event)}
                      onToggleSelected={(event) => {
                        event.stopPropagation();
                        toggleSelected(layer.id, true, false);
                      }}
                      onDragStart={() => setDraggingId(layer.id)}
                      onDragEnd={() => setDraggingId(null)}
                      onDrop={(targetLayerId, index) => {
                        if (draggingId && draggingId !== targetLayerId) {
                          props.onReorder(draggingId, index);
                        }
                        setDraggingId(null);
                      }}
                      onToggleVisible={() => props.onToggleVisible(layer.id)}
                      onToggleLocked={() => props.onToggleLocked(layer.id)}
                      onOpacity={(opacity) => props.onOpacity(layer.id, opacity)}
                      onColor={(color) => props.onColor(layer.id, color)}
                      onDuplicate={() => props.onDuplicate(layer.id)}
                      onDelete={() => props.onDelete(layer.id)}
                      onZoom={() => props.onZoom(layer.id)}
                      onExport={() => props.onExport(layer.id)}
                    />
                  ))}
                </div>
              ),
            )}
            {sections.ungrouped.length > 0 ? (
              <div
                className="border-b border-slate-800 bg-slate-900/70 px-2 py-1 text-[10px] text-slate-400"
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => {
                  if (draggingId) props.onMoveLayerToGroup(draggingId, null);
                  setDraggingId(null);
                }}
                data-testid="ungrouped-header"
              >
                未分组 · {sections.ungrouped.length}
              </div>
            ) : searching ? null : (
              <div className="border-b border-slate-800 bg-slate-900/40 px-2 py-1 text-[10px] text-slate-600" data-testid="ungrouped-header">
                未分组 · 0
              </div>
            )}
            {sections.ungrouped.map((layer) => (
              <LayerRow
                key={layer.id}
                layer={layer}
                index={props.doc.layers.findIndex((item) => item.id === layer.id)}
                group={null}
                active={layer.id === props.doc.activeLayerId}
                selected={selectedIds.includes(layer.id)}
                editing={editingId === layer.id}
                draft={draftName}
                dragging={draggingId === layer.id}
                onDraft={setDraftName}
                onStartEdit={() => {
                  setEditingId(layer.id);
                  setDraftName(layer.name);
                }}
                onCommitEdit={() => {
                  if (draftName.trim()) props.onRename(layer.id, draftName);
                  setEditingId(null);
                }}
                onCancelEdit={() => setEditingId(null)}
                onClick={(event) => handleLayerClick(layer.id, event)}
                onToggleSelected={(event) => {
                  event.stopPropagation();
                  toggleSelected(layer.id, true, false);
                }}
                onDragStart={() => setDraggingId(layer.id)}
                onDragEnd={() => setDraggingId(null)}
                onDrop={(targetLayerId, index) => {
                  if (draggingId && draggingId !== targetLayerId) {
                    props.onReorder(draggingId, index);
                  }
                  setDraggingId(null);
                }}
                onToggleVisible={() => props.onToggleVisible(layer.id)}
                onToggleLocked={() => props.onToggleLocked(layer.id)}
                onOpacity={(opacity) => props.onOpacity(layer.id, opacity)}
                onColor={(color) => props.onColor(layer.id, color)}
                onDuplicate={() => props.onDuplicate(layer.id)}
                onDelete={() => props.onDelete(layer.id)}
                onZoom={() => props.onZoom(layer.id)}
                onExport={() => props.onExport(layer.id)}
              />
            ))}
            {searching && flatLayerIds.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-slate-500">没有匹配的图层</p>
            ) : null}
          </>
        )}
      </div>

      <div className="space-y-2 border-t border-slate-800 p-3">
        <button
          type="button"
          onClick={props.onNewLayer}
          className="w-full rounded-md border border-slate-700 bg-slate-800/60 px-3 py-2 text-xs text-slate-200 hover:bg-slate-700/60"
        >
          + 新建图层
        </button>
        <button
          type="button"
          onClick={props.onImport}
          className="w-full rounded-md bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
        >
          导入 GPX / KML
        </button>
      </div>

      {groupDelete ? (
        <div className="fixed inset-0 z-[1000] grid place-items-center bg-slate-950/70 p-4" data-testid="group-delete-dialog">
          <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl">
            <h2 className="text-sm font-semibold text-slate-100">删除分组「{groupDelete.group.name}」？</h2>
            <p className="mt-1 text-[11px] leading-5 text-slate-400">
              默认只删除分组，{groupDelete.layerCount} 个图层会变为未分组。
            </p>
            <label className="mt-2 flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={deleteMembers}
                data-testid="group-delete-members"
                onChange={(event) => setDeleteMembers(event.target.checked)}
                className="accent-rose-500"
              />
              同时删除组内图层
            </label>
            <div className="mt-4 flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setGroupDelete(null)}
                className="rounded border border-slate-700 px-3 py-1.5 text-slate-300 hover:bg-slate-800"
              >
                取消
              </button>
              <button
                type="button"
                data-testid="group-delete-confirm"
                onClick={() => {
                  props.onGroupDelete(groupDelete.group.id, deleteMembers);
                  setGroupDelete(null);
                }}
                className={`rounded px-3 py-1.5 font-semibold ${
                  deleteMembers
                    ? 'bg-rose-500 text-slate-950 hover:bg-rose-400'
                    : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                }`}
              >
                删除分组
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function GroupHeader({
  group,
  layerCount,
  stats,
  pace,
  hasLockedMembers,
  collapsed,
  editing,
  draft,
  onDraft,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  onCollapsed,
  onVisible,
  onLocked,
  onOpacity,
  onDelete,
  onDropLayer,
}: {
  group: LayerGroup;
  layerCount: number;
  stats: ReturnType<typeof groupStats>;
  pace: PaceSettings;
  hasLockedMembers: boolean;
  collapsed: boolean;
  editing: boolean;
  draft: string;
  onDraft: (value: string) => void;
  onStartEdit: () => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onCollapsed: () => void;
  onVisible: () => void;
  onLocked: () => void;
  onOpacity: (opacity: number) => void;
  onDelete: () => void;
  onDropLayer: () => void;
}) {
  return (
    <div
      data-testid={`layer-group-${group.name}`}
      className="border-b border-slate-700/70 bg-slate-900/80 px-2 py-1.5"
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDropLayer}
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onCollapsed}
          aria-label={collapsed ? '展开分组' : '折叠分组'}
          className="grid h-5 w-5 place-items-center rounded text-[10px] text-slate-400 hover:bg-slate-700/60"
        >
          {collapsed ? '▸' : '▾'}
        </button>
        {editing ? (
          <input
            autoFocus
            value={draft}
            onChange={(event) => onDraft(event.target.value)}
            onBlur={onCommitEdit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onCommitEdit();
              if (event.key === 'Escape') onCancelEdit();
            }}
            className="min-w-0 flex-1 rounded border border-slate-600 bg-slate-950 px-1 py-0.5 text-xs text-slate-100 outline-none"
          />
        ) : (
          <span
            className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-200"
            title={group.name}
            onDoubleClick={onStartEdit}
            data-testid="group-name"
          >
            {group.name}
          </span>
        )}
        <button
          type="button"
          onClick={onVisible}
          aria-label={group.visible ? '隐藏分组' : '显示分组'}
          title={group.visible ? '隐藏分组' : '显示分组'}
          className={`grid h-5 w-5 place-items-center rounded text-[10px] ${
            group.visible ? 'text-slate-300' : 'text-slate-600'
          } hover:bg-slate-700/60`}
        >
          {group.visible ? '◉' : '○'}
        </button>
        <button
          type="button"
          onClick={onLocked}
          aria-label={group.locked ? '解锁分组' : '锁定分组'}
          title={group.locked ? '解锁分组' : '锁定分组'}
          className={`grid h-5 w-5 place-items-center rounded text-[10px] ${
            group.locked ? 'text-amber-300' : 'text-slate-600'
          } hover:bg-slate-700/60`}
        >
          {group.locked ? '🔒' : '🔓'}
        </button>
        <span className="text-[10px] text-slate-500">{layerCount}</span>
        <button
          type="button"
          onClick={onDelete}
          aria-label="删除分组"
          title="删除分组"
          className="grid h-5 w-5 place-items-center rounded text-[10px] text-rose-300 hover:bg-rose-500/20"
        >
          🗑
        </button>
      </div>
      <div className="mt-1 flex items-center gap-2 pl-6 text-[10px] text-slate-500" data-testid={`group-stats-${group.name}`}>
        <span className="min-w-0 flex-1 truncate">
          {formatDistance(stats.distanceMeters)} ·{' '}
          {stats.hasElevationData ? `↑${Math.round(stats.elevationGainMeters)}m` : '↑—'} · ≈
          {formatMinutes(estimateTravelTime(stats, pace).totalMinutes)}
          {hasLockedMembers ? ' · 含参考' : ''}
        </span>
      </div>
      <div className="mt-1 flex items-center gap-2 pl-6">
        <input
          type="range"
          min={10}
          max={100}
          step={1}
          value={Math.round(group.opacity * 100)}
          aria-label="分组透明度"
          data-testid={`group-opacity-${group.name}`}
          onChange={(event) => onOpacity(Number(event.target.value) / 100)}
          className="h-1 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-slate-700 accent-emerald-500"
        />
        <span className="w-8 shrink-0 text-right text-[10px] text-slate-500">
          {Math.round(group.opacity * 100)}%
        </span>
      </div>
    </div>
  );
}

function LayerRow({
  layer,
  index,
  group,
  active,
  selected,
  editing,
  draft,
  dragging,
  onDraft,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  onClick,
  onToggleSelected,
  onDragStart,
  onDragEnd,
  onDrop,
  onToggleVisible,
  onToggleLocked,
  onOpacity,
  onColor,
  onDuplicate,
  onDelete,
  onZoom,
  onExport,
}: {
  layer: TrackLayer;
  index: number;
  group: LayerGroup | null;
  active: boolean;
  selected: boolean;
  editing: boolean;
  draft: string;
  dragging: boolean;
  onDraft: (value: string) => void;
  onStartEdit: () => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onClick: (event: React.MouseEvent) => void;
  onToggleSelected: (event: React.MouseEvent) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDrop: (targetLayerId: string, index: number) => void;
  onToggleVisible: () => void;
  onToggleLocked: () => void;
  onOpacity: (opacity: number) => void;
  onColor: (color: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onZoom: () => void;
  onExport: () => void;
}) {
  const effectiveVisible = effectiveLayerVisibleForGroup(layer, group);
  return (
    <div
      data-testid={`layer-row-${layer.name}`}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.stopPropagation();
        onDrop(layer.id, index);
      }}
      onClick={onClick}
      className={`group border-b border-slate-800/70 px-2 py-2 transition ${
        active ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'
      } ${dragging ? 'opacity-50' : ''} ${effectiveVisible ? '' : 'opacity-50'} ${
        selected ? 'ring-1 ring-inset ring-emerald-500/40' : ''
      }`}
    >
      <div className="flex items-center gap-1.5">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => undefined}
          onClick={onToggleSelected}
          aria-label={`选择图层 ${layer.name}`}
          className="h-3 w-3 shrink-0 accent-emerald-500"
        />
        <button
          type="button"
          title={layer.visible ? '隐藏图层' : '显示图层'}
          aria-label={layer.visible ? '隐藏图层' : '显示图层'}
          className={`grid h-6 w-6 place-items-center rounded text-xs ${
            layer.visible ? 'text-slate-200' : 'text-slate-600'
          } hover:bg-slate-700/60`}
          onClick={(event) => {
            event.stopPropagation();
            onToggleVisible();
          }}
        >
          {layer.visible ? '◉' : '○'}
        </button>
        <button
          type="button"
          title={layer.locked ? '解锁图层' : '锁定图层'}
          aria-label={layer.locked ? '解锁图层' : '锁定图层'}
          className={`grid h-6 w-6 place-items-center rounded text-xs ${
            layer.locked ? 'text-amber-300' : 'text-slate-600'
          } hover:bg-slate-700/60`}
          onClick={(event) => {
            event.stopPropagation();
            onToggleLocked();
          }}
        >
          {layer.locked ? '🔒' : '🔓'}
        </button>
        <input
          type="color"
          aria-label="图层颜色"
          value={layer.color}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => onColor(event.target.value)}
          className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
        />
        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              autoFocus
              value={draft}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => onDraft(event.target.value)}
              onBlur={onCommitEdit}
              onKeyDown={(event) => {
                if (event.key === 'Enter') onCommitEdit();
                if (event.key === 'Escape') onCancelEdit();
              }}
              className="w-full rounded border border-slate-600 bg-slate-950 px-1 py-0.5 text-xs text-slate-100 outline-none"
            />
          ) : (
            <p
              className="truncate text-xs font-medium text-slate-200"
              title={layer.name}
              onDoubleClick={(event) => {
                event.stopPropagation();
                onStartEdit();
              }}
            >
              {layer.name}
            </p>
          )}
          <div className="mt-0.5 flex min-w-0 items-center justify-between gap-1">
            <p className="min-w-0 truncate whitespace-nowrap text-[10px] text-slate-500">
              {pointCount(layer)} 点 · {layer.track.segments.length} 条路径
              {layer.locked ? ' · 已锁定' : ''}
              {group?.locked ? ' · 组锁定' : ''}
            </p>
            {editing ? null : (
              <div className="flex shrink-0 items-center gap-0.5">
                <IconButton label="缩放到图层" onClick={onZoom}>
                  ⤢
                </IconButton>
                <IconButton label="复制图层" onClick={onDuplicate}>
                  ⧉
                </IconButton>
                <IconButton label="导出图层" onClick={onExport}>
                  ⤓
                </IconButton>
                <IconButton label="删除图层" danger onClick={onDelete}>
                  🗑
                </IconButton>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="mt-1 flex min-w-0 items-center gap-2 pl-14" onClick={(event) => event.stopPropagation()}>
        <input
          type="range"
          min={10}
          max={100}
          step={1}
          value={Math.round(layer.opacity * 100)}
          aria-label="图层不透明度"
          onChange={(event) => onOpacity(Number(event.target.value) / 100)}
          className="h-1 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-slate-700 accent-emerald-500"
        />
        <span className="w-8 shrink-0 text-right text-[10px] text-slate-500">
          {Math.round(layer.opacity * 100)}%
        </span>
      </div>
    </div>
  );
}

function effectiveLayerVisibleForGroup(layer: TrackLayer, group: LayerGroup | null): boolean {
  return layer.visible && (group?.visible ?? true);
}

function BatchButton({
  children,
  onClick,
  danger,
}: {
  children: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded px-1.5 py-0.5 ${
        danger ? 'text-rose-300 hover:bg-rose-500/10' : 'text-slate-300 hover:bg-slate-800'
      }`}
    >
      {children}
    </button>
  );
}

function IconButton({
  children,
  label,
  onClick,
  danger,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={`grid h-5 w-5 place-items-center rounded text-[10px] ${
        danger ? 'text-rose-300 hover:bg-rose-500/20' : 'text-slate-400 hover:bg-slate-700/60'
      }`}
    >
      {children}
    </button>
  );
}
