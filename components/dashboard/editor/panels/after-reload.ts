// A message to show once after the editor reloads itself (restore / discard reload the document from the server). sessionStorage, try/catch, never required.
export type AfterReload = { kind: "restored"; dropped: number } | { kind: "discarded"; undoBody: unknown; until: number };
const KEY = "agro.editor.after-reload";

export function setAfterReload(v: AfterReload): void {
  try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* ignore */ }
}
export function takeAfterReload(): AfterReload | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const v = JSON.parse(raw) as AfterReload;
    return v && (v.kind === "restored" || v.kind === "discarded") ? v : null;
  } catch { return null; }
}
