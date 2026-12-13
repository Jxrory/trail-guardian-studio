import { useState } from 'react';
import type { PlanDocument } from '../domain/types';
import { totalPoints } from '../domain/document';
import { formatDateTime } from '../lib/format';

interface DocumentListProps {
  documents: PlanDocument[];
  backupMessage: { tone: 'ok' | 'error'; text: string } | null;
  onCreate: () => void;
  onImportNew: (files: File[]) => void;
  onImportBackup: (files: File[], options: { restoreSettings: boolean }) => void;
  onExportBackup: (doc: PlanDocument) => void;
  onExportAllBackup: () => void;
  onImportFullBackup: (file: File) => void;
  onOpenTrash: () => void;
  onOpen: (doc: PlanDocument) => void;
  onRename: (doc: PlanDocument, name: string) => void;
  onDuplicate: (doc: PlanDocument) => void;
  onDelete: (doc: PlanDocument) => void;
}

export function DocumentList({
  documents,
  backupMessage,
  onCreate,
  onImportNew,
  onImportBackup,
  onExportBackup,
  onExportAllBackup,
  onImportFullBackup,
  onOpenTrash,
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
}: DocumentListProps) {
  const [restoreSettings, setRestoreSettings] = useState(false);
  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-950 text-slate-100">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-800 bg-slate-900/80 px-6">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-500/15 text-emerald-300">⛰</span>
          <div>
            <h1 className="text-base font-semibold tracking-wide">野径工坊</h1>
            <p className="text-[10px] uppercase tracking-widest text-slate-500">TrailGuardian Studio</p>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            data-testid="export-all-backup"
            onClick={onExportAllBackup}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            导出全部备份
          </button>
          <label className="flex items-center gap-1 text-[11px] text-slate-400">
            <input
              type="checkbox"
              data-testid="import-settings"
              checked={restoreSettings}
              onChange={(event) => setRestoreSettings(event.target.checked)}
              className="h-3 w-3 accent-emerald-500"
            />
            恢复设置
          </label>
          <button
            type="button"
            data-testid="open-trash"
            onClick={onOpenTrash}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            回收站
          </button>
          <label className="cursor-pointer rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
            导入 GPX 新建文档
            <input
              type="file"
              multiple
              accept=".gpx,.kml,application/gpx+xml,application/vnd.google-earth.kml+xml"
              className="hidden"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                if (files.length > 0) onImportNew(files);
                event.target.value = '';
              }}
            />
          </label>
          <label
            className="cursor-pointer rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            title="导入 .tgstudio 文档备份，用于恢复或迁移整个规划文档"
          >
            导入文档备份
            <input
              id="backup-import-input"
              data-testid="backup-import-input"
              type="file"
              multiple
              accept=".tgstudio,.json,application/json"
              className="hidden"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                if (files.length > 0) onImportBackup(files, { restoreSettings });
                event.target.value = '';
              }}
            />
          </label>
          <label className="cursor-pointer rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800" title="导入 .tgbackup 全量备份">
            导入全量备份
            <input
              id="full-backup-import-input"
              data-testid="full-backup-import-input"
              type="file"
              accept=".tgbackup,application/zip"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onImportFullBackup(file);
                event.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={onCreate}
            className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            + 新建文档
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto scrollbar-thin p-6">
        <div className="mx-auto max-w-5xl">
          <div className="mb-4 flex items-end justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-200">规划文档</h2>
              <p className="text-xs text-slate-500">所有数据只保存在当前浏览器；请定期导出备份。</p>
            </div>
            <span className="text-xs text-slate-500">{documents.length} 个文档</span>
          </div>

          {backupMessage ? (
            <p
              data-testid="backup-message"
              className={`mb-3 rounded-lg border px-3 py-2 text-xs ${
                backupMessage.tone === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              }`}
            >
              {backupMessage.text}
            </p>
          ) : null}

          {documents.length === 0 ? (
            <div className="grid place-items-center rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 px-6 py-20 text-center">
              <div className="mb-3 text-3xl opacity-40">🗺</div>
              <p className="text-sm text-slate-300">还没有规划文档</p>
              <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">
                新建一个空文档后导入 GPX/KML，或直接把轨迹文件拖进窗口。导入他人的轨迹默认锁定，作为参考叠加。
              </p>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={onCreate}
                  className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950"
                >
                  新建文档
                </button>
              </div>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {documents.map((doc) => {
                const visibleLayers = doc.layers.filter((layer) => layer.visible).length;
                return (
                  <article
                    key={doc.id}
                    data-testid={`document-${doc.name}`}
                    className="group cursor-pointer rounded-xl border border-slate-700/60 bg-slate-900/60 p-4 transition hover:border-emerald-500/50 hover:bg-slate-900"
                    onClick={() => onOpen(doc)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="min-w-0 truncate text-sm font-semibold text-slate-100" title={doc.name}>
                        {doc.name}
                      </h3>
                      <span className="shrink-0 text-[10px] text-slate-500">{formatDateTime(doc.updatedAt)}</span>
                    </div>
                    <p className="mt-2 text-[11px] text-slate-500">
                      {doc.layers.length} 个图层（{visibleLayers} 可见） · {totalPoints(doc)} 点
                    </p>
                    <div className="mt-3 flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                      <SmallAction onClick={() => onExportBackup(doc)}>导出备份</SmallAction>
                      <SmallAction
                        onClick={() => {
                          const name = window.prompt('重命名文档', doc.name)?.trim();
                          if (name) onRename(doc, name);
                        }}
                      >
                        重命名
                      </SmallAction>
                      <SmallAction onClick={() => onDuplicate(doc)}>复制</SmallAction>
                      <SmallAction
                        danger
                        onClick={() => {
                          if (window.confirm(`将文档「${doc.name}」移入回收站？可在 30 天内恢复。`)) onDelete(doc);
                        }}
                      >
                        删除
                      </SmallAction>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function SmallAction({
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
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={`rounded px-2 py-1 text-[11px] ${
        danger ? 'text-rose-300 hover:bg-rose-500/10' : 'text-slate-300 hover:bg-slate-800'
      }`}
    >
      {children}
    </button>
  );
}
