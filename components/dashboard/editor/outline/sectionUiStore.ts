import { create } from "zustand";

// Module 17.6: transient UI state of section management (dialogs, menu, insertion position). Not part of the document and never persisted.
export interface SectionUiState {
  deleteKey: string | null;
  refuseKey: string | null;
  renameKey: string | null;
  menu: { key: string; x: number; y: number } | null;
  /** Insertion position chosen with a "+" bar (null = after the selection, else at the end). */
  insertAt: number | null;
  /** The browser's iframe is being dragged over: Outline and canvas share one flag so the rows can dim. */
  dragging: boolean;
  set: (p: Partial<Omit<SectionUiState, "set">>) => void;
}

export const useSectionUi = create<SectionUiState>((set) => ({
  deleteKey: null,
  refuseKey: null,
  renameKey: null,
  menu: null,
  insertAt: null,
  dragging: false,
  set: (p) => set(p),
}));
