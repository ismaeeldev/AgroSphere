import { create } from "zustand";

// Module 17.9 / 17.16: tiny UI state for the flows that start in one place (top bar, Help menu) and render in another (EditorFlows): discard confirm and the tour.
export interface EditorFlowState {
  discardOpen: boolean;
  tourOpen: boolean;
  setDiscardOpen: (v: boolean) => void;
  setTourOpen: (v: boolean) => void;
}
export const useEditorFlowStore = create<EditorFlowState>((set) => ({
  discardOpen: false,
  tourOpen: false,
  setDiscardOpen: (discardOpen) => set({ discardOpen }),
  setTourOpen: (tourOpen) => set({ tourOpen }),
}));
