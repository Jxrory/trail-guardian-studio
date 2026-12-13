import { create } from 'zustand';
import type { PlanDocument, Selection, TrackClipboard } from '../domain/types';
import { MAX_UNDO_DEPTH } from '../domain/constants';

interface EditorState {
  doc: PlanDocument | null;
  readOnly: boolean;
  selection: Selection | null;
  clipboard: TrackClipboard | null;
  undoStack: PlanDocument[];
  redoStack: PlanDocument[];
  openDocument: (doc: PlanDocument) => void;
  setReadOnly: (readOnly: boolean) => void;
  closeDocument: () => void;
  commit: (recipe: (doc: PlanDocument) => PlanDocument) => void;
  updateView: (view: PlanDocument['view']) => void;
  setActiveLayerId: (layerId: string | null) => void;
  setSelection: (selection: Selection | null) => void;
  setClipboard: (clipboard: TrackClipboard | null) => void;
  undo: () => void;
  redo: () => void;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  doc: null,
  readOnly: false,
  selection: null,
  clipboard: null,
  undoStack: [],
  redoStack: [],
  openDocument: (doc) =>
    set({ doc, selection: null, clipboard: null, undoStack: [], redoStack: [] }),
  setReadOnly: (readOnly) => set({ readOnly }),
  closeDocument: () => set({ doc: null, selection: null, clipboard: null, undoStack: [], redoStack: [] }),
  commit: (recipe) => {
    const current = get().doc;
    if (!current || get().readOnly) return;
    const next = recipe(current);
    if (next === current) return;
    const undoStack = [...get().undoStack, current].slice(-MAX_UNDO_DEPTH);
    set({ doc: next, undoStack, redoStack: [], selection: null });
  },
  updateView: (view) => {
    const current = get().doc;
    if (!current) return;
    set({ doc: { ...current, view, updatedAt: Date.now() } });
  },
  setActiveLayerId: (layerId) => {
    const current = get().doc;
    if (!current) return;
    set({ doc: { ...current, activeLayerId: layerId }, selection: null });
  },
  setSelection: (selection) => set({ selection }),
  setClipboard: (clipboard) => set({ clipboard }),
  undo: () => {
    const { doc, undoStack, redoStack } = get();
    if (!doc || get().readOnly || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    set({
      doc: previous,
      undoStack: undoStack.slice(0, -1),
      redoStack: [...redoStack, doc].slice(-MAX_UNDO_DEPTH),
      selection: null,
    });
  },
  redo: () => {
    const { doc, undoStack, redoStack } = get();
    if (!doc || get().readOnly || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    set({
      doc: next,
      redoStack: redoStack.slice(0, -1),
      undoStack: [...undoStack, doc].slice(-MAX_UNDO_DEPTH),
      selection: null,
    });
  },
}));
