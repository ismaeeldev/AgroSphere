"use client";

import { toast } from "@/lib/toast";
import { t } from "@/lib/editor/strings";

// Module 17.2 primitive: the undo toast (17.16 section 5): 8 seconds, action "Undo". Used for delete, discard, restore, hide on all devices, paste.
export const UNDO_TOAST_MS = 8000;

export function showUndoToast(message: string, onUndo: () => void): void {
  toast.success(message, { duration: UNDO_TOAST_MS, action: { label: t("undo.action"), onClick: onUndo } });
}
