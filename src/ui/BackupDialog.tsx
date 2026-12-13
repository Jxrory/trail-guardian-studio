import { useEffect, useState } from 'react';
import type { PlanDocument } from '../domain/types';
import { listVersions } from '../persistence/versions';

interface BackupDialogProps {
  doc: PlanDocument;
  onClose: () => void;
  onExport: (options: { versions: boolean; settings: boolean }) => void;
}

export function BackupDialog({ doc, onClose, onExport }: BackupDialogProps) {
  const [versions, setVersions] = useState(false);
  const [settings, setSettings] = useState(false);
  const [versionCount, setVersionCount] = useState<number | null>(null);

  useEffect(() => {
    void listVersions(doc.id).then((items) => setVersionCount(items.length));
  }, [doc.id]);

  return (
    <div className="fixed inset-0 z-[1000] grid place-items-center bg-slate-950/70 p-4" data-testid="backup-dialog">
      <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-4 shadow-2xl">
        <div className="mb-3 flex items-start justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">导出文档备份</h2>
            <p className="mt-1 text-[11px] text-slate-500">.tgstudio JSON；默认只包含当前文档。</p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-800" aria-label="关闭导出备份">
            ✕
          </button>
        </div>
        <div className="space-y-2 text-xs text-slate-300">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              data-testid="backup-include-versions"
              checked={versions}
              onChange={(event) => setVersions(event.target.checked)}
              className="accent-emerald-500"
            />
            包含历史版本{versionCount !== null ? `（${versionCount} 个）` : ''}，文件会变大
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              data-testid="backup-include-settings"
              checked={settings}
              onChange={(event) => setSettings(event.target.checked)}
              className="accent-emerald-500"
            />
            包含地图与配速设置
          </label>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
            取消
          </button>
          <button
            type="button"
            data-testid="backup-confirm"
            onClick={() => onExport({ versions, settings })}
            className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            导出备份
          </button>
        </div>
      </div>
    </div>
  );
}
