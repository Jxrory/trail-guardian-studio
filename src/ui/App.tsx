import { useEffect, useRef, useState } from 'react';
import type { PlanDocument } from '../domain/types';
import { createDocument, duplicateDocument } from '../domain/document';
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
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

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
      onCreate={() => void create()}
      onImportNew={(files) => void createAndImport(files)}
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
