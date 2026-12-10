import { useState } from 'react';
import type { PlanDocument, TrackLayer } from '../domain/types';

interface LayerPanelProps {
  doc: PlanDocument;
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
}

function pointCount(layer: TrackLayer): number {
  return layer.track.segments.reduce((total, segment) => total + segment.length, 0);
}

export function LayerPanel(props: LayerPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-slate-400">图层</h2>
        <span className="text-[11px] text-slate-500">{props.doc.layers.length}</span>
      </div>
      <div data-testid="layer-list"
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden scrollbar-thin">
        {props.doc.layers.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <div className="text-2xl opacity-40">▦</div>
            <p className="text-sm text-slate-400">还没有轨迹图层</p>
            <p className="text-xs leading-5 text-slate-500">导入 GPX/KML，或新建一个空图层开始绘制。</p>
          </div>
        ) : (
          props.doc.layers.map((layer, index) => {
            const active = layer.id === props.doc.activeLayerId;
            return (
              <div
                key={layer.id}
                data-testid={`layer-row-${layer.name}`}
                draggable
                onDragStart={() => setDraggingId(layer.id)}
                onDragEnd={() => setDraggingId(null)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={() => {
                  if (draggingId && draggingId !== layer.id) props.onReorder(draggingId, index);
                  setDraggingId(null);
                }}
                onClick={() => props.onSelect(layer.id)}
                className={`group border-b border-slate-800/70 px-2 py-2 transition ${
                  active ? 'bg-emerald-500/10' : 'hover:bg-slate-800/40'
                } ${draggingId === layer.id ? 'opacity-50' : ''}`}
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    title={layer.visible ? '隐藏图层' : '显示图层'}
                    aria-label={layer.visible ? '隐藏图层' : '显示图层'}
                    className={`grid h-6 w-6 place-items-center rounded text-xs ${
                      layer.visible ? 'text-slate-200' : 'text-slate-600'
                    } hover:bg-slate-700/60`}
                    onClick={(event) => {
                      event.stopPropagation();
                      props.onToggleVisible(layer.id);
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
                      props.onToggleLocked(layer.id);
                    }}
                  >
                    {layer.locked ? '🔒' : '🔓'}
                  </button>
                  <input
                    type="color"
                    aria-label="图层颜色"
                    value={layer.color}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => props.onColor(layer.id, event.target.value)}
                    className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                  <div className="min-w-0 flex-1">
                    {editingId === layer.id ? (
                      <input
                        autoFocus
                        value={draftName}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => setDraftName(event.target.value)}
                        onBlur={() => {
                          if (draftName.trim()) props.onRename(layer.id, draftName);
                          setEditingId(null);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            if (draftName.trim()) props.onRename(layer.id, draftName);
                            setEditingId(null);
                          }
                          if (event.key === 'Escape') setEditingId(null);
                        }}
                        className="w-full rounded border border-slate-600 bg-slate-950 px-1 py-0.5 text-xs text-slate-100 outline-none"
                      />
                    ) : (
                      <p
                        className="truncate text-xs font-medium text-slate-200"
                        title={layer.name}
                        onDoubleClick={(event) => {
                          event.stopPropagation();
                          setEditingId(layer.id);
                          setDraftName(layer.name);
                        }}
                      >
                        {layer.name}
                      </p>
                    )}
                    <div className="mt-0.5 flex min-w-0 items-center justify-between gap-1">
                      <p className="min-w-0 truncate whitespace-nowrap text-[10px] text-slate-500">
                        {pointCount(layer)} 点 · {layer.track.segments.length} 条路径
                        {layer.locked ? ' · 已锁定' : ''}
                      </p>
                      {editingId === layer.id ? null : (
                        <div className="flex shrink-0 items-center gap-0.5">
                          <IconButton label="缩放到图层" onClick={() => props.onZoom(layer.id)}>
                            ⤢
                          </IconButton>
                          <IconButton label="复制图层" onClick={() => props.onDuplicate(layer.id)}>
                            ⧉
                          </IconButton>
                          <IconButton label="导出图层" onClick={() => props.onExport(layer.id)}>
                            ⤓
                          </IconButton>
                          <IconButton label="删除图层" danger onClick={() => props.onDelete(layer.id)}>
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
                    onChange={(event) => props.onOpacity(layer.id, Number(event.target.value) / 100)}
                    className="h-1 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-slate-700 accent-emerald-500"
                  />
                  <span className="w-8 shrink-0 text-right text-[10px] text-slate-500">{Math.round(layer.opacity * 100)}%</span>
                </div>
              </div>
            );
          })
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
    </div>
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
