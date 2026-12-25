import { getBlockDefinition } from "@/lib/cms/blocks/registry";
import type { PageKey } from "@/lib/cms/shared";
import { sectionLabel } from "@/lib/editor/selection-labels";
import { generateBlockKey } from "@/lib/editor/block-key";
import { CLIPBOARD_KEY, canAdd, canDelete, canDuplicate, copyBlock, parseClipboard, planPaste, typeOfKey, type Refusal } from "@/lib/editor/layout-commands";
import { t, type StringId } from "@/lib/editor/strings";
import { useEditorStore } from "@/stores/editorStore";
import { toast } from "@/lib/toast";
import { showUndoToast } from "../ui/UndoToast";
import { useSectionUi } from "./sectionUiStore";

// Module 17.6: section operations as plain functions over the editor store (dispatch + undo + live-region announcements). Components, the keyboard
// handler, the context menu and the drag layer all call these, so every path obeys the same rules and writes the same inverse patches.

export function nameOf(key: string): string {
  const s = useEditorStore.getState();
  const custom = s.doc.blocks?.[key]?.label;
  if (custom) return custom;
  const def = getBlockDefinition(typeOfKey(s.doc, key));
  return def && !def.core ? def.label : sectionLabel(s.pageKey as PageKey, key);
}

const REFUSAL_TEXT: Record<Refusal, StringId> = {
  unknown: "lib.refused.unknown",
  core: "lib.refused.core",
  page: "lib.refused.page",
  plan: "lib.refused.plan",
  max: "lib.refused.max",
  locked: "lib.refused.locked",
  cap: "lib.refused.cap",
};
export const refusalText = (r: Refusal): string => t(REFUSAL_TEXT[r]);

const announcePosition = (id: "live.added" | "live.duplicated" | "live.pasted", key: string) => {
  const s = useEditorStore.getState();
  s.announce(t(id, { name: nameOf(key), n: s.doc.order.indexOf(key) + 1, total: s.doc.order.length }));
};

/** Where "Add" lands: the chosen "+" slot, else right after the selected section, else the end. */
export function defaultInsertIndex(): number {
  const s = useEditorStore.getState();
  const ui = useSectionUi.getState();
  if (ui.insertAt !== null) return Math.min(ui.insertAt, s.doc.order.length);
  if (s.selection && s.doc.order.includes(s.selection)) return s.doc.order.indexOf(s.selection) + 1;
  return s.doc.order.length;
}

export function addBlock(type: string, index?: number): { ok: true; key: string } | { ok: false; reason: Refusal } {
  const s = useEditorStore.getState();
  const v = canAdd(s.doc, s.pageKey, type, s.plan);
  if (!v.ok) { s.announce(refusalText(v.reason)); return v; }
  const key = generateBlockKey(type, new Set([...s.doc.order, ...(s.doc.removed ?? [])]));
  const at = index ?? defaultInsertIndex();
  if (!s.dispatch({ type: "layout", op: { op: "add", pageKey: s.pageKey, blockType: type, key, index: at, plan: s.plan } })) return { ok: false, reason: "cap" };
  useSectionUi.getState().set({ insertAt: null });
  s.select(key);
  announcePosition("live.added", key);
  return { ok: true, key };
}

export function duplicateBlock(key: string): boolean {
  const s = useEditorStore.getState();
  const v = canDuplicate(s.doc, s.pageKey, key, s.plan);
  if (!v.ok) { s.announce(refusalText(v.reason)); return false; }
  const newKey = generateBlockKey(typeOfKey(s.doc, key), new Set([...s.doc.order, ...(s.doc.removed ?? [])]));
  if (!s.dispatch({ type: "layout", op: { op: "duplicate", pageKey: s.pageKey, key, newKey } })) return false;
  s.select(newKey);
  announcePosition("live.duplicated", newKey);
  return true;
}

/** Delete button / key: core sections get the "hide instead" dialog (copy 14), others the confirm dialog (copy 12). */
export function requestDelete(key: string): void {
  const s = useEditorStore.getState();
  if (s.readOnly || !s.doc.order.includes(key)) return;
  const v = canDelete(s.doc, key);
  if (v.ok) useSectionUi.getState().set({ deleteKey: key, menu: null });
  else useSectionUi.getState().set({ refuseKey: key, menu: null });
}

/** Confirmed: remove (draft change), show the undo toast (copy 13), move focus to the neighbouring row. Returns the key focus should go to. */
export function confirmDelete(key: string): string | null {
  const s = useEditorStore.getState();
  const i = s.doc.order.indexOf(key);
  const name = nameOf(key);
  if (!s.dispatch({ type: "layout", op: { op: "remove", key } })) return null;
  const order = useEditorStore.getState().doc.order;
  const next = order[i] ?? order[i - 1] ?? null;
  s.select(next);
  s.announce(t("live.removed", { name }));
  showUndoToast(t("delete.toast"), () => {
    useEditorStore.getState().undo();
  });
  return next;
}

export function hideBlock(key: string, hidden: boolean): void {
  useEditorStore.getState().dispatch({ type: "set-hidden", key, hidden });
}

export function moveBlock(key: string, toIndex: number): boolean {
  return useEditorStore.getState().dispatch({ type: "move-section", key, toIndex });
}

export function renameBlock(key: string, label: string): boolean {
  const s = useEditorStore.getState();
  const ok = s.dispatch({ type: "layout", op: { op: "rename", key, label } });
  if (ok) s.announce(t("live.renamed", { name: nameOf(key) }));
  return ok;
}

export function copySelected(key: string): boolean {
  const s = useEditorStore.getState();
  const clip = copyBlock(s.doc, key);
  if (!clip) return false;
  try {
    sessionStorage.setItem(CLIPBOARD_KEY, JSON.stringify(clip));
  } catch {
    /* storage blocked: nothing to paste later; say so */
    s.announce(t("lib.refused.unknown"));
    return false;
  }
  s.announce(t("live.copied", { name: nameOf(key) }));
  return true;
}

export function pasteBlock(): boolean {
  const s = useEditorStore.getState();
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(CLIPBOARD_KEY);
  } catch {
    raw = null;
  }
  const clip = parseClipboard(raw);
  if (!clip) { s.announce(t("lib.pasteEmpty")); return false; }
  const plan = planPaste(s.doc, s.pageKey, clip, defaultInsertIndex(), undefined, s.plan);
  if ("refused" in plan) {
    const msg = plan.refused === "core" ? t("lib.refused.pasteCore") : refusalText(plan.refused);
    s.announce(msg);
    showMessage(msg);
    return false;
  }
  if (!s.dispatch({ type: "layout", op: plan.op })) return false;
  const key = plan.op.op === "paste" ? plan.op.key : "";
  s.select(key);
  announcePosition("live.pasted", key);
  showUndoToast(t("live.pastedToast"), () => {
    useEditorStore.getState().undo();
  });
  return true;
}

function showMessage(text: string): void {
  toast.info(text);
}
