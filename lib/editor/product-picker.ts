// 17.12: pure helpers of the product picker (the route and the Inspector's picker share them). No React, no DOM, no network.
export const PRODUCT_PICK_MAX = 8;
export const PRODUCT_QUERY_MAX = 80;
export interface PickerProduct { id: string; name: string; imageUrl: string | null }

/** Trimmed search text, "" for none, null when too long (the route answers 400). */
export function clampProductQuery(raw: string | null): string | null {
  const q = (raw ?? "").replace(/[\u0000-\u001f]/g, " ").trim();
  return q.length > PRODUCT_QUERY_MAX ? null : q;
}

export function toPickerProduct(row: { id: string; name: string; images: string[] }): PickerProduct {
  return { id: row.id, name: row.name, imageUrl: row.images[0] ?? null };
}

/** Ids stored in the block, in order (item field `productId`). */
export function pickedIds(fields: Record<string, string> | undefined): string[] {
  const out: string[] = [];
  for (let i = 0; i < PRODUCT_PICK_MAX; i++) {
    const v = fields?.[`list:items:${i}:productId`];
    if (v === undefined) break;
    if (v) out.push(v);
  }
  return out;
}

/** The flat fields for a picked id list (the planner-free way to rewrite the whole list in one set of set-field commands). */
export function fieldsForIds(ids: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  ids.slice(0, PRODUCT_PICK_MAX).forEach((id, i) => { out[`list:items:${i}:productId`] = id; });
  return out;
}

export function canPickMore(count: number): boolean { return count < PRODUCT_PICK_MAX; }
