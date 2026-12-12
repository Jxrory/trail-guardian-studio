import { useEffect, useState } from 'react';
import { totalPoints } from '../domain/document';
import type { PlanDocument } from '../domain/types';
import { backupFileName, serializeDocumentBackup } from '../io/documentBackup';
import { downloadBlob } from '../io/download';
import {
  createVersion,
  deleteVersion,
  listVersions,
  VersionLimitError,
} from '../persistence/versions';
import {
  AUTO_VERSION_INTERVAL_MS,
  AUTO_VERSION_LIMIT,
  MANUAL_VERSION_LIMIT,
  type DocumentVersion,
} from '../persistence/versionPolicy';

interface VersionDialogProps {
  doc: PlanDocument;
  onClose: () => void;
  onRestore: (version: DocumentVersion) => Promise<void>;
}

const KIND_LABEL: Record<DocumentVersion['kind'], string> = {
  auto: '自动',
  manual: '手动',
  safety: '恢复前自动备份',
};

function formatVersionTime(millis: number): string {
  return new Date(millis).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function VersionDialog({ doc, onClose, onRestore }: VersionDialogProps) {
  const [versions, setVersions] = useState<DocumentVersion[]>([]);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const refresh = async () => {
    const rows = await listVersions(doc.id);
    setVersions(rows);
    setLoading(false);
  };

  useEffect(() => {
    void refresh();
    // Only reload when switching documents; local saves call refresh explicitly.
  }, [doc.id]);

  const saveManual = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await createVersion(doc, 'manual', note.trim() || '手动保存');
      setNote('');
      await refresh();
      setMessage({ tone: 'ok', text: '已保存当前版本' });
    } catch (error) {
      setMessage({
        tone: 'error',
        text: error instanceof VersionLimitError ? error.message : '保存版本失败，浏览器存储可能已满',
      });
    } finally {
      setBusy(false);
    }
  };

  const restore = async (version: DocumentVersion) => {
    const when = formatVersionTime(version.createdAt);
    if (!window.confirm(`恢复到 ${when} 的版本？当前状态会先自动保存为一个版本。`)) return;
    setBusy(true);
    setMessage(null);
    try {
      await onRestore(version);
      await refresh();
      setMessage({ tone: 'ok', text: `已恢复到 ${when} 的版本` });
    } catch (error) {
      console.error(error);
      setMessage({ tone: 'error', text: '恢复失败，当前文档未被修改' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (version: DocumentVersion) => {
    if (!window.confirm(`删除 ${formatVersionTime(version.createdAt)} 的版本？该操作不可撤销。`)) return;
    setBusy(true);
    await deleteVersion(version.id);
    await refresh();
    setBusy(false);
  };

  const exportVersion = (version: DocumentVersion) => {
    downloadBlob(
      new Blob([serializeDocumentBackup(version.document)], { type: 'application/json;charset=utf-8' }),
      backupFileName(version.document),
    );
  };

  const intervalMinutes = Math.round(AUTO_VERSION_INTERVAL_MS / 60_000);

  return (
    <div
      className="fixed inset-0 z-[1000] grid place-items-center bg-slate-950/70 p-4 backdrop-blur-sm"
      data-testid="version-dialog"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-3 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">历史版本</h2>
            <p className="text-xs text-slate-500">
              自动快照最多每 {intervalMinutes} 分钟 1 个，保留最近 {AUTO_VERSION_LIMIT} 个；手动版本最多 {MANUAL_VERSION_LIMIT} 个。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800"
            aria-label="关闭历史版本"
          >
            ✕
          </button>
        </div>

        <div className="mb-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <p className="mb-2 text-[11px] text-slate-400">
            当前文档：{doc.layers.length} 个图层 · {totalPoints(doc)} 点。快照包含图层、路径颜色、标注点与视图，不含底图设置。
          </p>
          <div className="flex gap-2">
            <input
              value={note}
              data-testid="version-note"
              onChange={(event) => setNote(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !busy) void saveManual();
              }}
              maxLength={80}
              placeholder="版本备注（可选），例如：出发前计划"
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              data-testid="version-save"
              disabled={busy}
              onClick={() => void saveManual()}
              className="shrink-0 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              保存当前版本
            </button>
          </div>
        </div>

        {message ? (
          <p
            data-testid="version-message"
            className={`mb-3 rounded-lg border px-3 py-2 text-xs ${
              message.tone === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
            }`}
          >
            {message.text}
          </p>
        ) : null}

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
          {loading ? (
            <p className="px-1 py-6 text-center text-xs text-slate-500">正在读取历史版本…</p>
          ) : versions.length === 0 ? (
            <p className="px-1 py-8 text-center text-xs text-slate-500">
              还没有历史版本。首次修改文档后会自动生成快照，也可以现在手动保存。
            </p>
          ) : (
            versions.map((version) => (
              <article
                key={version.id}
                data-testid="version-item"
                className="rounded-xl border border-slate-800 bg-slate-950/50 p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      version.kind === 'manual'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : version.kind === 'safety'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-slate-700/60 text-slate-300'
                    }`}
                  >
                    {KIND_LABEL[version.kind]}
                  </span>
                  <span className="text-xs font-medium text-slate-200">{formatVersionTime(version.createdAt)}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-slate-400" title={version.label}>
                    {version.label}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {version.document.layers.length} 图层 · {totalPoints(version.document)} 点
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="version-restore"
                    disabled={busy}
                    onClick={() => void restore(version)}
                    className="rounded bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                  >
                    恢复
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => exportVersion(version)}
                    className="rounded px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                  >
                    导出备份
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove(version)}
                    className="rounded px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10 disabled:opacity-40"
                  >
                    删除
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
