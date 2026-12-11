import { useEffect, useRef, useState } from 'react';
import type { PlanDocument } from '../domain/types';
import { createDocument, duplicateDocument } from '../domain/document';
import { backupFileName, parseDocumentBackup, serializeDocumentBackup } from '../io/documentBackup';
import { downloadBlob } from '../io/download';
import { newId } from '../lib/id';
import { deleteDocument, getLastDocumentId, listDocuments, loadDocument, saveDocument, setLastDocumentId } from '../persistence/documents';
import { useEditorStore } from '../store/editorStore';
import { useSettingsStore } from '../store/settingsStore';
import { DocumentList } from './DocumentList';
import { Editor } from './Editor';

export function App() {
  const { hydrate } = useSettingsStore();
  const doc = useEditorStore((state) => state.doc);
  const openDocument = useEditorStore((state) => state.openDocument);
  const closeDocument = useEditorStore((state) => state.closeDocument);
  const [documents, setDocuments] = useState<PlanDocument[]>([]);
  const [view, setView] = useState<'list' | 'editor'>('list');
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed' | 'idle'>('idle');
  const [backupMessage, setBackupMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  const showBackupMessage = (tone: 'ok' | 'error', text: string) => {
    setBackupMessage({ tone, text });
    if (messageTimer.current) clearTimeout(messageTimer.current);
    messageTimer.current = setTimeout(() => setBackupMessage(null), 6000);
  };

  const exportBackup = (target: PlanDocument) => {
    downloadBlob(
      new Blob([serializeDocumentBackup(target)], { type: 'application/json;charset=utf-8' }),
      backupFileName(target),
    );
  };

  const importBackups = async (files: File[]) => {
    const knownIds = new Set(documents.map((item) => item.id));
    const failures: string[] = [];
    let imported = 0;
    for (const file of files) {
      try {
        const parsed = parseDocumentBackup(await file.text());
        const target = knownIds.has(parsed.id)
          ? { ...parsed, id: newId('doc'), name: `${parsed.name}（导入）`, updatedAt: Date.now() }
          : parsed;
        await saveDocument(target);
        knownIds.add(target.id);
        imported += 1;
      } catch (error) {
        failures.push(`${file.name}：${error instanceof Error ? error.message : '读取失败'}`);
      }
    }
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

  const refresh = async () => {
    const docs = await listDocuments();
    setDocuments(docs);
    return docs;
  };

  useEffect(() => {
    void hydrate();
    void (async () => {
      const docs = await refresh();
      const lastId = await getLastDocumentId();
      if (lastId) {
        const last = docs.find((item) => item.id === lastId) ?? (await loadDocument(lastId));
        if (last) {
          openDocument(last);
          setView('editor');
        }
      }
    })();
  }, [hydrate, openDocument]);

  const persist = async (target: PlanDocument) => {
    setSaveState('saving');
    try {
      await saveDocument(target);
      setSaveState('saved');
      await refresh();
    } catch (error) {
      console.error(error);
      setSaveState('failed');
    }
  };

  useEffect(() => {
    if (!doc) return;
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
      if (doc) void saveDocument(doc);
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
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
    setPendingFiles(files);
  };

  const open = async (target: PlanDocument) => {
    const loaded = target;
    openDocument(loaded);
    setView('editor');
    setSaveState('saved');
    await setLastDocumentId(loaded.id);
  };

  const create = async () => {
    const fresh = createDocument();
    await saveDocument(fresh);
    await setLastDocumentId(fresh.id);
    openDocument(fresh);
    setView('editor');
    setSaveState('saved');
    await refresh();
  };

  const backToList = async () => {
    if (doc) await persist(doc);
    closeDocument();
    setView('list');
    await setLastDocumentId(null);
    await refresh();
  };

  const saveNow = async () => {
    if (doc) await persist(doc);
  };

  return view === 'editor' && doc ? (
    <Editor
      saveState={saveState}
      pendingFiles={pendingFiles}
      onConsumeFiles={() => setPendingFiles(null)}
      onBack={() => void backToList()}
      onSaveNow={() => void saveNow()}
    />
  ) : (
    <DocumentList
      documents={documents}
      backupMessage={backupMessage}
      onCreate={() => void create()}
      onImportNew={(files) => void createAndImport(files)}
      onImportBackup={(files) => void importBackups(files)}
      onExportBackup={exportBackup}
      onOpen={(target) => void open(target)}
      onRename={(target, name) => {
        const updated = { ...target, name, updatedAt: Date.now() };
        void saveDocument(updated).then(refresh);
      }}
      onDuplicate={(target) => {
        void saveDocument(duplicateDocument(target)).then(refresh);
      }}
      onDelete={(target) => {
        void deleteDocument(target.id).then(refresh);
      }}
    />
  );
}
