import type { PlanDocument } from '../domain/types';
import type { TrashItem } from '../persistence/trash';
import { formatDateTime } from '../lib/format';

interface TrashViewProps {
  items: TrashItem[];
  documents: PlanDocument[];
  onBack: () => void;
  onRestore: (item: TrashItem) => void;
  onDelete: (item: TrashItem) => void;
  onEmpty: () => void;
}

export function TrashView({ items, documents, onBack, onRestore, onDelete, onEmpty }: TrashViewProps) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-950 text-slate-100" data-testid="trash-view">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-800 bg-slate-900/80 px-6">
        <button type="button" onClick={onBack} className="rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200">
          ← 文档列表
        </button>
        <div>
          <h1 className="text-base font-semibold tracking-wide">回收站</h1>
          <p className="text-[10px] uppercase tracking-widest text-slate-500">保留 30 天</p>
        </div>
        <span className="ml-auto text-xs text-slate-500" data-testid="trash-count">
          {items.length} 项
        </span>
        <button
          type="button"
          data-testid="trash-empty"
          disabled={items.length === 0}
          onClick={() => {
            if (window.confirm('清空回收站？回收站中的文档与历史版本将被彻底删除。')) onEmpty();
          }}
          className="rounded border border-rose-500/40 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10 disabled:opacity-40"
        >
          清空回收站
        </button>
      </header>
      <main className="flex-1 overflow-y-auto p-6 scrollbar-thin">
        <div className="mx-auto max-w-4xl space-y-2">
          {items.length === 0 ? (
            <div className="grid place-items-center rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 px-6 py-20 text-center">
              <div className="mb-3 text-3xl opacity-40">♻</div>
              <p className="text-sm text-slate-300">回收站是空的</p>
              <p className="mt-1 text-xs text-slate-500">删除的文档或图层会在这里保留 30 天。</p>
            </div>
          ) : (
            items.map((item) => (
              <article
                key={item.id}
                data-testid={`trash-item-${item.name}`}
                className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-3"
              >
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                  {item.kind === 'document' ? '文档' : '图层'}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-200">{item.name}</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    删除于 {formatDateTime(item.deletedAt)} · 保留至 {formatDateTime(item.expiresAt)}
                    {item.kind === 'document' ? ` · ${item.document.layers.length} 个图层` : ''}
                  </p>
                  {item.kind === 'layer' &&
                  !documents.some((doc) => doc.id === item.parentDocumentId) ? (
                    <p className="mt-0.5 text-[10px] text-amber-300">原文档在回收站或已删除，需先恢复文档</p>
                  ) : null}
                </div>
                <button
                  type="button"
                  data-testid="trash-restore"
                  disabled={
                    item.kind === 'layer' &&
                    !documents.some((doc) => doc.id === item.parentDocumentId)
                  }
                  onClick={() => onRestore(item)}
                  
                  className="rounded bg-emerald-500/15 px-2.5 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  恢复
                </button>
                <button
                  type="button"
                  data-testid="trash-delete"
                  onClick={() => {
                    if (window.confirm(`彻底删除「${item.name}」？该操作不可撤销。`)) onDelete(item);
                  }}
                  className="rounded px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10"
                >
                  彻底删除
                </button>
              </article>
            ))
          )}
        </div>
      </main>
    </div>
  );
}
