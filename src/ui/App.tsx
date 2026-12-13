import { useEffect, useRef, useState } from 'react';
import type { PlanDocument } from '../domain/types';
import { createDocument, duplicateDocument, normalizeDocument } from '../domain/document';
import { backupFileName, parseDocumentBackupFile, serializeDocumentBackup } from '../io/documentBackup';
import { downloadBlob } from '../io/download';
import { DocumentLease } from '../lib/docLease';
import { newId } from '../lib/id';
import { getLastDocumentId, listDocuments, loadDocument, saveDocument, setLastDocumentId } from '../persistence/documents';
import { shouldCreateAutoVersion, type DocumentVersion } from '../persistence/versionPolicy';
import { createVersion, deleteVersionsForDocument, importVersions, latestAutoVersionAt, listVersions, replaceVersions } from '../persistence/versions';
import {
  emptyTrash,
  listTrash,
  permanentlyDeleteTrash,
  purgeExpiredTrash,
  restoreDocument,
  restoreLayer,
  trashDocument,
  type TrashItem,
} from '../persistence/trash';
import { useEditorStore } from '../store/editorStore';
import { useSettingsStore } from '../store/settingsStore';
import { APP_VERSION } from '../domain/constants';
import { downloadBytes } from '../io/download';
import {
  buildFullBackupArchive,
  fullBackupFileName,
  parseFullBackupArchive,
  type FullBackupPayload,
  type ParsedFullBackup,
} from '../io/fullBackup';
import { DocumentList } from './DocumentList';
import { TrashView } from './TrashView';
import { BackupDialog } from './BackupDialog';
import { FullBackupDialog } from './FullBackupDialog';
import { FullBackupImportDialog, type BackupImportChoice } from './FullBackupImportDialog';
import { Editor } from './Editor';

export function App() {
  const { hydrate } = useSettingsStore();
  const updateSettings = useSettingsStore((state) => state.update);
  const doc = useEditorStore((state) => state.doc);
  const openDocument = useEditorStore((state) => state.openDocument);
  const closeDocument = useEditorStore((state) => state.closeDocument);
  const setReadOnly = useEditorStore((state) => state.setReadOnly);
  const readOnly = useEditorStore((state) => state.readOnly);
  const [documents, setDocuments] = useState<PlanDocument[]>([]);
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [view, setView] = useState<'list' | 'editor' | 'trash'>('list');
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed' | 'idle'>('idle');
  const [backupMessage, setBackupMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [backupTarget, setBackupTarget] = useState<PlanDocument | null>(null);
  const [fullBackup, setFullBackup] = useState<{
    payload: FullBackupPayload;
    versionCount: number;
    estimateBytes: number;
  } | null>(null);
  const [fullBackupPreview, setFullBackupPreview] = useState<ParsedFullBackup | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabIdRef = useRef<string>(sessionStorage.getItem('trail-guardian-tab-id') ?? crypto.randomUUID());
  sessionStorage.setItem('trail-guardian-tab-id', tabIdRef.current);
  const leaseRef = useRef<DocumentLease | null>(null);
  const baselineRef = useRef<PlanDocument | null>(null);
  const latestAutoAtRef = useRef<number | null>(null);
  const saveSeqRef = useRef(0);
  const viewRef = useRef(view);
  viewRef.current = view;

  const showBackupMessage = (tone: 'ok' | 'error', text: string) => {
    setBackupMessage({ tone, text });
    if (messageTimer.current) clearTimeout(messageTimer.current);
    messageTimer.current = setTimeout(() => setBackupMessage(null), 6000);
  };

  const exportBackup = async (
    target: PlanDocument,
    options: { versions: boolean; settings: boolean },
  ) => {
    const versions = options.versions ? await listVersions(target.id) : undefined;
    const settingsState = useSettingsStore.getState();
    const settings = options.settings
      ? {
          satelliteEnabled: settingsState.satelliteEnabled,
          labelsEnabled: settingsState.labelsEnabled,
          contoursEnabled: settingsState.contoursEnabled,
          contourOpacity: settingsState.contourOpacity,
          view: settingsState.view,
          pace: settingsState.pace,
        }
      : undefined;
    downloadBlob(
      new Blob([
        serializeDocumentBackup(target, Date.now(), {
          versions,
          settings,
          appVersion: APP_VERSION,
        }),
      ], { type: 'application/json;charset=utf-8' }),
      backupFileName(target),
    );
    setBackupTarget(null);
  };

  const importBackups = async (files: File[], restoreSettings = false) => {
    const knownIds = new Set(documents.map((item) => item.id));
    const failures: string[] = [];
    let imported = 0;
    let settingsPatch: Partial<ReturnType<typeof useSettingsStore.getState>> | null = null;
    for (const file of files) {
      try {
        const bundle = parseDocumentBackupFile(await file.text());
        const target = knownIds.has(bundle.document.id)
          ? {
              ...bundle.document,
              id: newId('doc'),
              name: `${bundle.document.name}（导入）`,
              updatedAt: Date.now(),
            }
          : bundle.document;
        await saveDocument(target);
        if (bundle.versions && bundle.versions.length > 0) {
          await importVersions(target.id, bundle.versions);
        }
        if (restoreSettings && bundle.settings) settingsPatch = bundle.settings;
        knownIds.add(target.id);
        imported += 1;
      } catch (error) {
        failures.push(`${file.name}：${error instanceof Error ? error.message : '读取失败'}`);
      }
    }
    if (settingsPatch) updateSettings(settingsPatch);
    await refresh();
    if (failures.length > 0) {
      showBackupMessage(
        'error',
        `${imported > 0 ? `已导入 ${imported} 个；` : ''}${failures.length} 个文件未能导入：${failures[0]}`,
      );
    } else if (imported > 0) {
      showBackupMessage('ok', `已导入 ${imported} 个文档备份`);
    }
  };

  const openFullBackup = async () => {
    const documents = await listDocuments();
    if (documents.length === 0) {
      showBackupMessage('error', '还没有可备份的文档');
      return;
    }
    const versionsByDocument: Record<string, Awaited<ReturnType<typeof listVersions>>> = {};
    let versionCount = 0;
    for (const document of documents) {
      const versions = await listVersions(document.id);
      versionsByDocument[document.id] = versions;
      versionCount += versions.length;
    }
    const settingsState = useSettingsStore.getState();
    const payload: FullBackupPayload = {
      documents,
      versionsByDocument,
      settings: {
        satelliteEnabled: settingsState.satelliteEnabled,
        labelsEnabled: settingsState.labelsEnabled,
        contoursEnabled: settingsState.contoursEnabled,
        contourOpacity: settingsState.contourOpacity,
        view: settingsState.view,
        pace: settingsState.pace,
      },
      appVersion: APP_VERSION,
    };
    const encoder = new TextEncoder();
    const estimateBytes =
      encoder.encode(JSON.stringify(documents)).length +
      encoder.encode(JSON.stringify(versionsByDocument)).length;
    setFullBackup({ payload, versionCount, estimateBytes });
  };

  const exportFullBackup = (options: { versions: boolean; settings: boolean }) => {
    if (!fullBackup) return;
    const payload: FullBackupPayload = {
      ...fullBackup.payload,
      versionsByDocument: options.versions ? fullBackup.payload.versionsByDocument : {},
      settings: options.settings ? fullBackup.payload.settings : undefined,
    };
    const bytes = buildFullBackupArchive(payload);
    downloadBytes(fullBackupFileName(), bytes);
    setFullBackup(null);
  };

  const importFullBackup = async (file: File) => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const preview = parseFullBackupArchive(bytes);
      setFullBackupPreview(preview);
    } catch (error) {
      showBackupMessage('error', `${file.name}：${error instanceof Error ? error.message : '无法读取备份'}`);
    }
  };

  const applyFullBackup = async (choices: BackupImportChoice[], restoreSettings: boolean) => {
    if (!fullBackupPreview) return;
    let imported = 0;
    try {
      for (const [index, entry] of fullBackupPreview.documents.entries()) {
        const choice = choices[index];
        if (choice === 'skip') continue;
        let target = entry.document;
        if (choice === 'copy') {
          target = {
            ...target,
            id: newId('doc'),
            name: `${target.name}（导入）`,
            updatedAt: Date.now(),
          };
        }
        await saveDocument(target);
        if (entry.versions && entry.versions.length > 0) {
          if (choice === 'overwrite') await replaceVersions(target.id, entry.versions);
          else await importVersions(target.id, entry.versions);
        } else if (choice === 'overwrite') {
          await deleteVersionsForDocument(target.id);
        }
        imported += 1;
      }
      if (restoreSettings && fullBackupPreview.settings) {
        updateSettings(fullBackupPreview.settings);
      }
      setFullBackupPreview(null);
      await refresh();
      showBackupMessage('ok', `已导入 ${imported} 个文档${fullBackupPreview.warnings.length > 0 ? `；${fullBackupPreview.warnings.length} 个文件损坏已跳过` : ''}`);
    } catch (error) {
      showBackupMessage('error', `导入失败：${error instanceof Error ? error.message : '未知错误'}`);
    }
  };

  const refresh = async () => {
    const docs = await listDocuments();
    setDocuments(docs);
    return docs;
  };

  const refreshTrash = async () => {
    setTrashItems(await listTrash());
  };

  useEffect(() => {
    void hydrate();
    void (async () => {
      await purgeExpiredTrash();
      await refreshTrash();
      const docs = await refresh();
      const lastId = await getLastDocumentId();
      if (lastId) {
        const last = docs.find((item) => item.id === lastId) ?? (await loadDocument(lastId));
        if (last) {
          openDocument(last);
          startLease(last);
          baselineRef.current = last;
          latestAutoAtRef.current = await latestAutoVersionAt(last.id);
          setView('editor');
        }
      }
    })();
  }, [hydrate, openDocument]);

  const persist = async (target: PlanDocument) => {
    const seq = ++saveSeqRef.current;
    setSaveState('saving');
    try {
      const previous = baselineRef.current;
      if (
        previous &&
        previous.id === target.id &&
        shouldCreateAutoVersion(previous, target, latestAutoAtRef.current)
      ) {
        try {
          await createVersion(previous, 'auto', '自动快照');
          latestAutoAtRef.current = Date.now();
        } catch (error) {
          // Snapshot failure must not block the actual document save.
          console.error(error);
        }
      }
      if (seq !== saveSeqRef.current) return;
      await saveDocument(target);
      if (seq !== saveSeqRef.current) return;
      baselineRef.current = target;
      setSaveState('saved');
      await refresh();
    } catch (error) {
      console.error(error);
      setSaveState('failed');
    }
  };

  const releaseLease = () => {
    leaseRef.current?.release();
    leaseRef.current = null;
    setReadOnly(false);
  };

  const startLease = (document: PlanDocument) => {
    leaseRef.current?.release();
    const lease = new DocumentLease(document.id, tabIdRef.current, {
      onTakeover: async () => {
        const current = useEditorStore.getState().doc;
        if (current) await persist(current);
        setReadOnly(true);
      },
    });
    leaseRef.current = lease;
    const mode = lease.start();
    setReadOnly(mode === 'reader');
  };

  const takeoverEditing = async () => {
    const lease = leaseRef.current;
    if (!lease) return;
    const ok = await lease.requestTakeover();
    if (!ok) {
      window.alert('接管失败：请确认另一个标签页仍打开且浏览器支持跨标签页通信');
      return;
    }
    const current = useEditorStore.getState().doc;
    if (current) {
      const loaded = await loadDocument(current.id);
      if (loaded) {
        openDocument(loaded);
        baselineRef.current = loaded;
        latestAutoAtRef.current = await latestAutoVersionAt(loaded.id);
      }
    }
    setReadOnly(false);
  };

  useEffect(() => {
    if (!doc || readOnly) return;
    if (!viewRef.current) return;
    setSaveState('saving');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void persist(doc), 300);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [doc]);

  useEffect(() => {
    const flush = () => {
      const current = useEditorStore.getState().doc;
      if (!current || useEditorStore.getState().readOnly) return;
      baselineRef.current = current;
      void saveDocument(current);
    };
    const handlePageHide = () => {
      flush();
      releaseLease();
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('unload', handlePageHide);
    window.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('unload', handlePageHide);
      window.removeEventListener('visibilitychange', flush);
    };
  }, [doc]);

  useEffect(() => {
    const onDragOver = (event: DragEvent) => event.preventDefault();
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      const files = Array.from(event.dataTransfer?.files ?? []).filter((file) =>
        /\.(gpx|kml)$/i.test(file.name),
      );
      if (files.length === 0) return;
      if (viewRef.current === 'list') {
        void createAndImport(files);
      } else {
        setPendingFiles(files);
      }
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  const createAndImport = async (files: File[]) => {
    const fresh = createDocument(`导入 ${new Date().toLocaleDateString('zh-CN')}`);
    await saveDocument(fresh);
    await setLastDocumentId(fresh.id);
    openDocument(fresh);
    setView('editor');
    startLease(fresh);
    baselineRef.current = fresh;
    latestAutoAtRef.current = null;
    setPendingFiles(files);
  };

  const open = async (target: PlanDocument) => {
    const loaded = target;
    openDocument(loaded);
    setView('editor');
    setSaveState('saved');
    startLease(loaded);
    baselineRef.current = loaded;
    latestAutoAtRef.current = await latestAutoVersionAt(loaded.id);
    await setLastDocumentId(loaded.id);
  };

  const create = async () => {
    const fresh = createDocument();
    await saveDocument(fresh);
    await setLastDocumentId(fresh.id);
    openDocument(fresh);
    setView('editor');
    setSaveState('saved');
    startLease(fresh);
    baselineRef.current = fresh;
    latestAutoAtRef.current = null;
    await refresh();
  };

  const backToList = async () => {
    if (doc && !useEditorStore.getState().readOnly) await persist(doc);
    releaseLease();
    baselineRef.current = null;
    latestAutoAtRef.current = null;
    closeDocument();
    setView('list');
    await setLastDocumentId(null);
    await refresh();
  };

  const saveNow = async () => {
    if (doc && !useEditorStore.getState().readOnly) await persist(doc);
  };

  const restoreVersion = async (version: DocumentVersion) => {
    const current = useEditorStore.getState().doc;
    if (!current || useEditorStore.getState().readOnly) return;
    // Invalidate any debounced/in-flight save of the pre-restore state.
    saveSeqRef.current += 1;
    await createVersion(current, 'safety', '恢复前自动备份', { ignoreManualLimit: true });
    latestAutoAtRef.current = Date.now();
    const restored = normalizeDocument({ ...version.document, updatedAt: Date.now() });
    await saveDocument(restored);
    baselineRef.current = restored;
    openDocument(restored);
    setSaveState('saved');
    await refresh();
  };

  if (view === 'trash') {
    return (
      <TrashView
        items={trashItems}
        documents={documents}
        onBack={() => {
          setView('list');
          void refresh();
        }}
        onRestore={(item) => {
          void (async () => {
            try {
              if (item.kind === 'document') {
                const restored = await restoreDocument(item);
                await setLastDocumentId(restored.id);
              } else {
                await restoreLayer(item);
              }
              await refreshTrash();
              await refresh();
            } catch (error) {
              window.alert(error instanceof Error ? error.message : '恢复失败');
            }
          })();
        }}
        onDelete={(item) => {
          void (async () => {
            await permanentlyDeleteTrash(item);
            await refreshTrash();
            await refresh();
          })();
        }}
        onEmpty={() => {
          void (async () => {
            await emptyTrash();
            await refreshTrash();
          })();
        }}
      />
    );
  }

  return view === 'editor' && doc ? (
    <Editor
      saveState={saveState}
      pendingFiles={pendingFiles}
      onConsumeFiles={() => setPendingFiles(null)}
      onBack={() => void backToList()}
      onSaveNow={() => void saveNow()}
      onRestoreVersion={restoreVersion}
      onBackup={() => setBackupTarget(doc)}
      readOnly={readOnly}
      onTakeover={() => void takeoverEditing()}
    />
  ) : (
    <>
      <DocumentList
        documents={documents}
      backupMessage={backupMessage}
      onCreate={() => void create()}
      onImportNew={(files) => void createAndImport(files)}
      onImportBackup={(files, options) => void importBackups(files, options.restoreSettings)}
      onExportBackup={(target) => setBackupTarget(target)}
      onExportAllBackup={() => void openFullBackup()}
      onImportFullBackup={(file) => void importFullBackup(file)}
      onOpenTrash={() => {
        setView('trash');
        void refreshTrash();
      }}
      onOpen={(target) => void open(target)}
      onRename={(target, name) => {
        const updated = { ...target, name, updatedAt: Date.now() };
        void saveDocument(updated).then(refresh);
      }}
      onDuplicate={(target) => {
        void saveDocument(duplicateDocument(target)).then(refresh);
      }}
        onDelete={(target) => {
          void (async () => {
            await trashDocument(target);
            const lastId = await getLastDocumentId();
            if (lastId === target.id) await setLastDocumentId(null);
            await refresh();
            await refreshTrash();
          })();
        }}
      />
      {backupTarget ? (
        <BackupDialog
          doc={backupTarget}
          onClose={() => setBackupTarget(null)}
          onExport={(options) => void exportBackup(backupTarget, options)}
        />
      ) : null}
      {fullBackup ? (
        <FullBackupDialog
          documents={fullBackup.payload.documents}
          versionCount={fullBackup.versionCount}
          estimateBytes={fullBackup.estimateBytes}
          onClose={() => setFullBackup(null)}
          onExport={exportFullBackup}
        />
      ) : null}
      {fullBackupPreview ? (
        <FullBackupImportDialog
          preview={fullBackupPreview}
          existingIds={documents.map((document) => document.id)}
          onClose={() => setFullBackupPreview(null)}
          onConfirm={(choices, restoreSettings) => void applyFullBackup(choices, restoreSettings)}
        />
      ) : null}
    </>
  );
}
