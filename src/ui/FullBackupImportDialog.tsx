import { useState } from 'react';
import type { ParsedFullBackup } from '../io/fullBackup';

export type BackupImportChoice = 'overwrite' | 'copy' | 'skip';

interface FullBackupImportDialogProps {
  preview: ParsedFullBackup;
  existingIds: string[];
  onClose: () => void;
  onConfirm: (choices: BackupImportChoice[], restoreSettings: boolean) => void;
}

export function FullBackupImportDialog({ preview, existingIds, onClose, onConfirm }: FullBackupImportDialogProps) {
  const [choices, setChoices] = useState<BackupImportChoice[]>(() =>
    preview.documents.map((entry) =>
      existingIds.includes(entry.document.id) ? 'copy' : 'overwrite',
    ),
  );
  const [restoreSettings, setRestoreSettings] = useState(false);

  const setAll = (choice: BackupImportChoice) =>
    setChoices(preview.documents.map(() => choice));

  return (
    <div className="fixed inset-0 z-[1000] grid place-items-center bg-slate-950/70 p-4" data-testid="full-backup-import-dialog">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl scrollbar-thin">
        <div className="mb-3 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">导入全量备份</h2>
            <p className="mt-1 text-xs text-slate-500">
              {preview.documents.length} 个文档
              {preview.appVersion ? ` · 备份版本 ${preview.appVersion}` : ''}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-800" aria-label="关闭导入预览">
            ✕
          </button>
        </div>

        <div className="mb-3 flex flex-wrap gap-1.5 text-[11px]">
          <button type="button" data-testid="full-backup-all-overwrite" onClick={() => setAll('overwrite')} className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800">
            全部覆盖
          </button>
          <button type="button" data-testid="full-backup-all-copy" onClick={() => setAll('copy')} className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800">
            全部保留副本
          </button>
          <button type="button" data-testid="full-backup-all-skip" onClick={() => setAll('skip')} className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800">
            全部跳过
          </button>
        </div>

        {preview.warnings.length > 0 ? (
          <ul className="mb-3 space-y-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            {preview.warnings.map((warning) => (
              <li key={warning}>· {warning}</li>
            ))}
          </ul>
        ) : null}

        <div className="mb-4 space-y-2">
          {preview.documents.map((entry, index) => {
            const conflict = existingIds.includes(entry.document.id);
            const points = entry.document.layers.reduce(
              (total, layer) => total + layer.track.segments.reduce((sum, segment) => sum + segment.length, 0),
              0,
            );
            return (
              <div key={`${entry.document.id}-${index}`} data-testid="full-backup-document" className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs text-slate-300">
                <span className="min-w-0 flex-1 truncate">
                  {entry.document.name}
                  {conflict ? <span className="ml-2 text-amber-300">冲突</span> : null}
                </span>
                <span className="text-[10px] text-slate-500">
                  {entry.document.layers.length} 图层 · {points} 点
                  {entry.versions?.length ? ` · ${entry.versions.length} 版本` : ''}
                </span>
                <select
                  data-testid={`full-backup-choice-${index}`}
                  value={choices[index]}
                  onChange={(event) => {
                    const choice = event.target.value as BackupImportChoice;
                    setChoices((current) => current.map((item, i) => (i === index ? choice : item)));
                  }}
                  className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[11px] text-slate-300"
                >
                  <option value="overwrite">覆盖</option>
                  <option value="copy">保留副本</option>
                  <option value="skip">跳过</option>
                </select>
              </div>
            );
          })}
        </div>

        {preview.settings ? (
          <label className="mb-4 flex items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              data-testid="full-backup-import-settings"
              checked={restoreSettings}
              onChange={(event) => setRestoreSettings(event.target.checked)}
              className="accent-emerald-500"
            />
            同时恢复地图与配速设置
          </label>
        ) : null}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
            取消
          </button>
          <button
            type="button"
            data-testid="full-backup-import-confirm"
            onClick={() => onConfirm(choices, restoreSettings)}
            className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
          >
            导入
          </button>
        </div>
      </div>
    </div>
  );
}
