import type { DrawTarget } from '../domain/types';
import type { EditorTool } from '../map/EditorMap';

interface ToolbarProps {
  tool: EditorTool;
  readOnly: boolean;
  drawTarget: DrawTarget;
  demSampling: boolean;
  hasSelection: boolean;
  canPaste: boolean;
  onTool: (tool: EditorTool) => void;
  onDrawTarget: (target: DrawTarget) => void;
  onDemSampling: (value: boolean) => void;
  onDelete: () => void;
  onCopy: () => void;
  onPaste: () => void;
}

const TOOLS: Array<{ id: EditorTool; label: string; key: string; icon: string }> = [
  { id: 'select', label: '选择 / 编辑', key: 'V', icon: '➤' },
  { id: 'insert', label: '加点', key: 'I', icon: '＋' },
  { id: 'draw', label: '点击连线', key: 'D', icon: '⌁' },
  { id: 'freehand', label: '自由手绘', key: 'F', icon: '✎' },
  { id: 'connect', label: '连接路径', key: 'C', icon: '🔗' },
  { id: 'poi', label: '标注点', key: 'P', icon: '◉' },
];

export function Toolbar({
  tool,
  readOnly,
  drawTarget,
  demSampling,
  hasSelection,
  canPaste,
  onTool,
  onDrawTarget,
  onDemSampling,
  onDelete,
  onCopy,
  onPaste,
}: ToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-700/60 bg-slate-900/90 p-1.5 shadow-xl backdrop-blur">
      {TOOLS.map((item) => (
        <button
          key={item.id}
          type="button"
          data-testid={`tool-${item.id}`}
          aria-pressed={tool === item.id}
          title={`${item.label} (${item.key})`}
          disabled={readOnly && item.id !== 'select'}
          onClick={() => onTool(item.id)}
          className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition disabled:cursor-not-allowed disabled:opacity-40 ${
            tool === item.id
              ? 'bg-emerald-500 font-semibold text-slate-950'
              : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <span>{item.icon}</span>
          <span className="hidden sm:inline">{item.label}</span>
          <kbd className={`hidden rounded px-1 text-[10px] sm:inline ${tool === item.id ? 'bg-emerald-950/20' : 'bg-slate-800 text-slate-500'}`}>
            {item.key}
          </kbd>
        </button>
      ))}

      {tool === 'draw' || tool === 'freehand' ? (
        <label className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300">
          <span className="text-slate-500">绘制到</span>
          <select
            value={drawTarget}
            data-testid="draw-target"
            onChange={(event) => onDrawTarget(event.target.value as DrawTarget)}
            className="rounded bg-slate-800 px-1 py-0.5 text-[11px] text-slate-200 outline-none"
          >
            <option value="new">新图层</option>
            <option value="current">当前图层</option>
          </select>
        </label>
      ) : null}

      {tool === 'draw' || tool === 'freehand' || tool === 'connect' ? (
        <label className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-2 py-1 text-[11px] text-slate-300">
          <input
            type="checkbox"
            checked={demSampling}
            onChange={(event) => onDemSampling(event.target.checked)}
            className="accent-emerald-500"
          />
          DEM 采样海拔
        </label>
      ) : null}

      <span className="mx-1 h-5 w-px bg-slate-700" />

      <button
        type="button"
        data-testid="copy-selection"
        disabled={!hasSelection}
        onClick={onCopy}
        className="rounded-lg px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
      >
        复制选段
      </button>
      <button
        type="button"
        data-testid="paste-clipboard"
        disabled={readOnly || !canPaste}
        onClick={onPaste}
        className="rounded-lg px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
      >
        粘贴
      </button>
      <button
        type="button"
        data-testid="delete-selection"
        disabled={readOnly || !hasSelection}
        onClick={onDelete}
        className="rounded-lg px-2 py-1.5 text-xs text-rose-300 hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40"
      >
        删除选中
      </button>
    </div>
  );
}
