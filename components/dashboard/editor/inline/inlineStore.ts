"use client";

import { create } from "zustand";

// Module 17.4: transient state of inline editing (NOT the document: nothing here is saved). `editing` mirrors the canvas field being typed in so the
// inspector shows the live value and counter; `linkRequest` lets the floating toolbar open the link picker in the inspector.
interface InlineState {
  editing: { sectionKey: string; field: string; max: number; value: string } | null;
  linkRequest: { sectionKey: string; field: string; n: number } | null;
  start: (sectionKey: string, field: string, max: number, value: string) => void;
  preview: (sectionKey: string, field: string, value: string) => void;
  end: () => void;
  requestLink: (sectionKey: string, field: string) => void;
  clearLinkRequest: () => void;
  /** 17.4 (B2): the canvas toolbar's Link button on a Markdown field: the inspector opens its Markdown link picker for that field. */
  mdLinkRequest: { sectionKey: string; field: string; n: number } | null;
  requestMdLink: (sectionKey: string, field: string) => void;
  clearMdLinkRequest: () => void;
}

let n = 0;
export const useInlineStore = create<InlineState>((set) => ({
  editing: null,
  linkRequest: null,
  start: (sectionKey, field, max, value) => set({ editing: { sectionKey, field, max, value } }),
  preview: (sectionKey, field, value) => set((s) => (s.editing && s.editing.sectionKey === sectionKey && s.editing.field === field ? { editing: { ...s.editing, value } } : s)),
  end: () => set({ editing: null }),
  requestLink: (sectionKey, field) => set({ linkRequest: { sectionKey, field, n: ++n } }),
  clearLinkRequest: () => set({ linkRequest: null }),
  mdLinkRequest: null,
  requestMdLink: (sectionKey, field) => set({ mdLinkRequest: { sectionKey, field, n: ++n } }),
  clearMdLinkRequest: () => set({ mdLinkRequest: null }),
}));
