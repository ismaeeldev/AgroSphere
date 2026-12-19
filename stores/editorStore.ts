import { create } from "zustand";
import { applyCommand, applyPatches, emptyDoc, pushHistory, type Command, type EditorDoc, type HistoryEntry } from "@/lib/editor/commands";
import type { EditorDevice } from "@/lib/editor/devices";
import { t } from "@/lib/editor/strings";
import { fieldLabel, sectionLabel } from "@/lib/editor/selection-labels";
import type { PageKey } from "@/lib/cms/shared";

// Module 17.2 editor store (Zustand, as 17.2 asks). The ONLY place the working copy is written; dispatch(command) is the only way to change it.
// Skeleton scope: pure in-memory document + undo/redo (17.9 hardens it and adds persistence / autosave). Components subscribe with selectors.

export type SaveStatus = "saved" | "saving" | "error" | "conflict";
export type LeftTab = "add" | "outline" | "pages" | "brand" | "checks" | "history";
export type Zoom = "fit" | "100" | "75" | "50";

export interface EditorState {
  /** Set by init(); the shell renders its skeleton until the store has been seeded for THIS mount. */
  bootKey: string;
  pageKey: string;
  device: EditorDevice;
  selection: string | null;
  /** 17.3: the selected field inside `selection` (Page > Section > Field). null = the section itself is selected. */
  field: string | null;
  /** 17.3: a selected live (locked) region; mutually exclusive with `selection`. */
  lockedSel: string | null;
  /** 17.3: the section under the pointer in the canvas or the Outline (both sides write it, both highlight from it). */
  hoverKey: string | null;
  /** 17.3: bumped to ask the canvas to re-fetch server truth (after publish). */
  refreshTick: number;
  doc: EditorDoc;
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** True when the document differs from the last state the server confirmed (savedSig); undo/redo back to that state is clean again. */
  dirty: boolean;
  /** Signature of the document the server last confirmed (set by init and markSaved). */
  savedSig: string;
  saveStatus: SaveStatus;
  readOnly: boolean;
  /** 17.6: the tenant plan tier (Library gating); undefined = unknown, nothing is greyed out. */
  plan: string | undefined;
  offline: boolean;
  sessionEnded: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  leftTab: LeftTab;
  zoom: Zoom;
  flash: { key: string; n: number } | null;
  announcement: { id: number; text: string };
  /** 17.5: the open image dialog, bound to the block + field that opened it (uploads and edits go to THIS key, not the current selection). */
  /** 17.9: the server's per-field validation errors from the last refused page-save (`sections.<key>.<field>` -> message); cleared by the next save. */
  saveErrors: Record<string, string>;
  imageDialog: { kind: "replace" | "crop" | "alt" | "remove"; key: string; field: string } | null;

  init: (p: { bootKey: string; pageKey: string; device: EditorDevice; selection: string | null; doc: EditorDoc; readOnly: boolean; offline?: boolean; plan?: string | null }) => void;
  dispatch: (cmd: Command) => boolean;
  undo: () => boolean;
  redo: () => boolean;
  setDevice: (d: EditorDevice) => void;
  select: (key: string | null, field?: string | null) => void;
  selectLocked: (kind: string | null) => void;
  setHover: (key: string | null) => void;
  requestCanvasRefresh: () => void;
  setPanels: (p: Partial<Pick<EditorState, "leftOpen" | "rightOpen" | "leftTab" | "zoom">>) => void;
  setOffline: (v: boolean) => void;
  setSessionEnded: (v: boolean) => void;
  /** The server now holds `doc` (what a successful flush sent): the saved baseline moves there. */
  markSaved: (doc: EditorDoc) => void;
  /** 17.9 restore: replace the working document with the mirrored one (history restarts; the baseline stays the server's, so it is dirty). */
  replaceDoc: (doc: EditorDoc) => void;
  setSaveStatus: (s: SaveStatus) => void;
  setSaveErrors: (e: Record<string, string>) => void;
  announce: (text: string) => void;
  openImageDialog: (kind: "replace" | "crop" | "alt" | "remove", key: string, field: string) => void;
  closeImageDialog: () => void;
}

const ANNOUNCE_GAP_MS = 800;
let lastAnnounceAt = 0;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let announceId = 0;

/** Stable text of a document (the dirty baseline compare). */
export const docSig = (d: EditorDoc): string => JSON.stringify(d);

const keyOf = (label: string): string | null => label.split(":")[1] ?? null;

export const useEditorStore = create<EditorState>((set, get) => {
  const emit = (text: string) => {
    // One announcement per 800 ms (17.16 section 8.4): the newest text wins while we wait.
    const wait = ANNOUNCE_GAP_MS - (Date.now() - lastAnnounceAt);
    const fire = () => {
      lastAnnounceAt = Date.now();
      pendingTimer = null;
      set({ announcement: { id: ++announceId, text } });
    };
    if (pendingTimer) clearTimeout(pendingTimer);
    if (wait <= 0) fire();
    else pendingTimer = setTimeout(fire, wait);
  };
  const labelOf = (k: string | null) => (k ? k.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase()) : "");

  return {
    bootKey: "",
    pageKey: "home",
    device: "desktop",
    selection: null,
    field: null,
    lockedSel: null,
    hoverKey: null,
    refreshTick: 0,
    doc: emptyDoc(),
    past: [],
    future: [],
    dirty: false,
    savedSig: "",
    saveStatus: "saved",
    readOnly: false,
    plan: undefined,
    offline: false,
    sessionEnded: false,
    leftOpen: true,
    rightOpen: true,
    leftTab: "outline",
    zoom: "fit",
    flash: null,
    announcement: { id: 0, text: "" },
    imageDialog: null,
    saveErrors: {},

    init: (p) => {
      if (pendingTimer) clearTimeout(pendingTimer);
      pendingTimer = null;
      set({ ...p, plan: p.plan ?? undefined, field: null, lockedSel: null, hoverKey: null, past: [], future: [], dirty: false, savedSig: docSig(p.doc), saveStatus: "saved", flash: null, imageDialog: null });
    },

    dispatch: (cmd) => {
      const s = get();
      if (s.readOnly || s.sessionEnded) return false;
      // 17.10 10.4: the global header / footer are a fixed pair: no reorder, hide, add, duplicate, paste or delete of a block (list items inside them are editable).
      if (s.pageKey === "global" && (cmd.type === "move-section" || cmd.type === "set-hidden" || (cmd.type === "layout" && !["move-item", "duplicate-item", "remove-item", "add-item"].includes(cmd.op.op)))) return false;
      const applied = applyCommand(s.doc, cmd);
      if (!applied) return false;
      const entry: HistoryEntry = {
        patches: applied.patches,
        inverse: applied.inverse,
        label: applied.label,
        coalesceKey: cmd.type === "set-field" ? (cmd.coalesceKey ?? `${cmd.key}.${cmd.field}`) : cmd.type === "set-fields" ? (cmd.coalesceKey ?? `${cmd.key}.${Object.keys(cmd.fields).join("+")}`) : undefined,
        at: Date.now(),
      };
      const past = pushHistory(s.past, entry);
      set({ doc: applied.doc, past, future: [], dirty: docSig(applied.doc) !== s.savedSig });
      const key = keyOf(applied.label);
      const idx = key ? applied.doc.order.indexOf(key) : -1;
      if (cmd.type === "move-section") emit(t("live.moved", { name: labelOf(cmd.key), n: idx + 1, total: applied.doc.order.length }));
      if (cmd.type === "set-hidden") emit(t(cmd.hidden ? "live.hidden" : "live.shown", { name: labelOf(cmd.key) }));
      if (cmd.type === "replace-image") emit(t("live.imageReplaced"));
      if (cmd.type === "remove-image") emit(t("live.imageRemoved"));
      if (cmd.type === "set-alt") emit(t("live.altSaved"));
      if (cmd.type === "set-image-crop") emit(t("live.cropSaved"));
      return true;
    },

    undo: () => {
      const s = get();
      const entry = s.past[s.past.length - 1];
      if (!entry || s.readOnly || s.sessionEnded) return false;
      const key = keyOf(entry.label);
      const doc = applyPatches(s.doc, entry.inverse);
      set({
        doc,
        past: s.past.slice(0, -1),
        future: [entry, ...s.future],
        dirty: docSig(doc) !== s.savedSig,
        flash: key ? { key, n: (s.flash?.n ?? 0) + 1 } : s.flash,
      });
      emit(t("live.undone"));
      return true;
    },

    redo: () => {
      const s = get();
      const entry = s.future[0];
      if (!entry || s.readOnly || s.sessionEnded) return false;
      const key = keyOf(entry.label);
      const doc = applyPatches(s.doc, entry.patches);
      set({
        doc,
        past: [...s.past, entry],
        future: s.future.slice(1),
        dirty: docSig(doc) !== s.savedSig,
        flash: key ? { key, n: (s.flash?.n ?? 0) + 1 } : s.flash,
      });
      emit(t("live.redone"));
      return true;
    },

    setDevice: (device) => {
      if (get().device === device) return;
      set({ device });
      emit(t("live.device", { device: t(device === "desktop" ? "shell.device.desktop" : device === "tablet" ? "shell.device.tablet" : "shell.device.mobile") }));
    },

    select: (selection, field = null) => {
      const prev = get();
      const f = selection ? field : null;
      if (prev.selection === selection && prev.field === f && prev.lockedSel === null) return;
      const hadSelection = prev.selection !== null || prev.lockedSel !== null;
      set({ selection, field: f, lockedSel: null });
      if (selection && f) emit(t("live.selectedField", { name: sectionLabel(prev.pageKey as PageKey, selection), field: fieldLabel(prev.pageKey as PageKey, selection, f) }));
      else if (selection) emit(t("live.selected", { name: sectionLabel(prev.pageKey as PageKey, selection), n: prev.doc.order.indexOf(selection) + 1, total: prev.doc.order.length }));
      else if (hadSelection) emit(t("live.selectedPage"));
    },

    selectLocked: (kind) => {
      if (get().lockedSel === kind && get().selection === null) return;
      set({ lockedSel: kind, selection: null, field: null });
      if (kind) emit(t("live.selectedLocked", { name: kind }));
    },

    setHover: (hoverKey) => {
      if (get().hoverKey !== hoverKey) set({ hoverKey });
    },

    requestCanvasRefresh: () => set((s) => ({ refreshTick: s.refreshTick + 1 })),

    setPanels: (p) => set(p),
    setOffline: (offline) => {
      if (get().offline === offline) return;
      set({ offline });
      emit(t(offline ? "live.offline" : "live.online"));
    },
    setSessionEnded: (sessionEnded) => set({ sessionEnded }),
    markSaved: (doc) => {
      const savedSig = docSig(doc);
      set((s) => ({ savedSig, dirty: docSig(s.doc) !== savedSig }));
    },
    replaceDoc: (doc) => set((s) => ({ doc, past: [], future: [], dirty: docSig(doc) !== s.savedSig })),
    setSaveStatus: (saveStatus) => set({ saveStatus }),
    setSaveErrors: (saveErrors) => set({ saveErrors }),
    announce: emit,
    openImageDialog: (kind, key, field) => set({ imageDialog: { kind, key, field } }),
    closeImageDialog: () => set({ imageDialog: null }),
  };
});
