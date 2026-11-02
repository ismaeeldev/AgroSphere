// Client-safe (no server imports): the exact reorder toast copy from the 12.2 UI reference.
export function reorderToastMessage(r: { addedCount: number; skippedCount: number }): { kind: "success" | "warning" | "error"; text: string } {
  if (r.addedCount === 0) return { kind: "error", text: "None of these items are available to reorder right now." };
  const items = `${r.addedCount} ${r.addedCount === 1 ? "item" : "items"} added`;
  if (r.skippedCount === 0) return { kind: "success", text: `${items} to your cart` };
  return { kind: "warning", text: `${items} — ${r.skippedCount} ${r.skippedCount === 1 ? "is" : "are"} no longer available` };
}
