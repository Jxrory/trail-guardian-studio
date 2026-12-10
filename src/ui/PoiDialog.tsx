import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { POI_META, POI_TYPES } from '../domain/constants';
import type { Poi, PoiDraft, PoiType } from '../domain/types';
import { formatCoordinate } from '../lib/format';

interface PoiDialogProps {
  initial?: Poi | null;
  lat: number;
  lng: number;
  onCancel: () => void;
  onSave: (draft: PoiDraft) => void;
}

const FIELD_CLASS =
  'w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-emerald-400/70 focus:ring-2 focus:ring-emerald-500/20';
const READONLY_CLASS =
  'w-full rounded-lg border border-slate-700/60 bg-slate-950/30 px-3 py-2 font-mono text-xs text-slate-400';

export function PoiDialog({ initial, lat, lng, onCancel, onSave }: PoiDialogProps) {
  const editing = initial !== null && initial !== undefined;
  const [type, setType] = useState<PoiType>(initial?.type ?? 'marker');
  const [name, setName] = useState(initial?.name ?? '未命名点');
  const [desc, setDesc] = useState(initial?.desc ?? '');
  const [elevation, setElevation] = useState(
    initial?.ele !== null && initial?.ele !== undefined ? String(initial.ele) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setType(initial?.type ?? 'marker');
    setName(initial?.name ?? '未命名点');
    setDesc(initial?.desc ?? '');
    setElevation(
      initial?.ele !== null && initial?.ele !== undefined ? String(initial.ele) : '',
    );
    setError(null);
  }, [initial]);

  useEffect(() => {
    nameRef.current?.focus();
    nameRef.current?.select();
  }, [initial]);

  useEffect(() => {
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onCancel();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [onCancel]);

  const save = () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('名称不能为空');
      nameRef.current?.focus();
      return;
    }

    const elevationText = elevation.trim();
    let elevationValue: number | null = null;
    if (elevationText) {
      const parsed = Number(elevationText);
      if (!Number.isFinite(parsed)) {
        setError('海拔必须是有效数字');
        return;
      }
      elevationValue = parsed;
    }

    setError(null);
    onSave({
      type,
      name: trimmedName,
      desc: desc.trim(),
      lat,
      lng,
      ele: elevationValue,
      time: initial?.time ?? null,
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter') return;

    const target = event.target as HTMLElement;
    if (target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON') return;
    event.preventDefault();
    save();
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      data-testid="poi-dialog"
      onKeyDown={handleKeyDown}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="poi-dialog-title"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-700/70 bg-slate-900 shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-4">
          <div>
            <h2 id="poi-dialog-title" className="text-base font-semibold text-slate-100">
              {editing ? '编辑标注点' : '新增标注点'}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {editing ? '修改类型、名称、备注与海拔。' : '在地图上记录一个有用的地点。'}
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={onCancel}
            className="grid h-8 w-8 place-items-center rounded-lg text-lg text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
          >
            ×
          </button>
        </header>

        <div className="space-y-4 px-5 py-4">
          <div>
            <div className="mb-1.5 text-[11px] uppercase tracking-wider text-slate-500">类型</div>
            <div className="grid grid-cols-5 gap-2">
              {POI_TYPES.map((poiType) => {
                const meta = POI_META[poiType];
                const selected = type === poiType;
                return (
                  <button
                    key={poiType}
                    type="button"
                    aria-pressed={selected}
                    aria-label={meta.label}
                    data-testid={`poi-type-${poiType}`}
                    onClick={() => {
                      setType(poiType);
                      setError(null);
                    }}
                    className={`flex flex-col items-center gap-1 rounded-lg border px-1 py-2 transition ${
                      selected
                        ? 'border-emerald-400/70 bg-emerald-400/10 text-emerald-100'
                        : 'border-slate-700/60 bg-slate-950/40 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span className="text-[11px]">{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="poi-name" className="mb-1.5 block text-[11px] uppercase tracking-wider text-slate-500">
              名称
            </label>
            <input
              ref={nameRef}
              id="poi-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
              placeholder="未命名点"
              className={`${FIELD_CLASS} ${error === '名称不能为空' ? 'border-rose-400/60' : ''}`}
              aria-invalid={error === '名称不能为空' ? 'true' : 'false'}
              aria-label="名称"
            />
          </div>

          <div>
            <label htmlFor="poi-desc" className="mb-1.5 block text-[11px] uppercase tracking-wider text-slate-500">
              备注
            </label>
            <textarea
              id="poi-desc"
              value={desc}
              onChange={(event) => setDesc(event.target.value)}
              rows={3}
              placeholder="补充说明、水源情况、风险提示等"
              className={`${FIELD_CLASS} resize-none`}
              aria-label="备注"
            />
          </div>

          <div>
            <label htmlFor="poi-elevation" className="mb-1.5 block text-[11px] uppercase tracking-wider text-slate-500">
              海拔（米，可空）
            </label>
            <input
              id="poi-elevation"
              type="number"
              step="1"
              value={elevation}
              onChange={(event) => {
                setElevation(event.target.value);
                setError(null);
              }}
              placeholder="留空则不记录"
              className={FIELD_CLASS}
              aria-label="海拔"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="poi-lat" className="mb-1.5 block text-[11px] uppercase tracking-wider text-slate-500">
                纬度
              </label>
              <input id="poi-lat" readOnly value={formatCoordinate(lat)} className={READONLY_CLASS} aria-label="纬度" />
            </div>
            <div>
              <label htmlFor="poi-lng" className="mb-1.5 block text-[11px] uppercase tracking-wider text-slate-500">
                经度
              </label>
              <input id="poi-lng" readOnly value={formatCoordinate(lng)} className={READONLY_CLASS} aria-label="经度" />
            </div>
          </div>

          {error ? (
            <p className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
              {error}
            </p>
          ) : null}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3.5">
          <button
            type="button"
            data-testid="poi-cancel"
            onClick={onCancel}
            className="rounded-lg border border-slate-700 px-3.5 py-2 text-sm text-slate-300 transition hover:border-slate-500 hover:bg-slate-800/70"
          >
            取消
          </button>
          <button
            type="submit"
            data-testid="poi-save"
            className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-950/30 transition hover:bg-emerald-400"
          >
            保存
          </button>
        </footer>
      </form>
    </div>
  );
}
