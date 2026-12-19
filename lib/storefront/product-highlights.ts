import { withTenantContext } from "@/lib/auth-db";
import { VISIBLE_PRODUCT, formatPrice } from "@/lib/storefront/home-catalog";
import { safeImageUrl } from "@/lib/storefront/home-content";
import { LISTING_LABEL_RULE } from "@/lib/storefront/catalog";

// 17.12 Product highlights data: ONE findMany by ids, tenant-scoped twice (RLS + explicit tenantId), visible products only (same rule as the catalog).
// Result keeps the owner's order; missing / archived / deleted ids are dropped. Cached 5 s per tenant+ids (a just-archived product leaves within seconds).
export type HighlightProduct = { id: string; name: string; priceLabel: string; image: string | null };
const TTL_MS = 5000;
const cache = new Map<string, { at: number; v: HighlightProduct[] }>();

export async function loadHighlightProducts(tenantId: string, ids: readonly string[]): Promise<HighlightProduct[]> {
  const key = `${tenantId}|${ids.join(",")}`;
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && now - hit.at < TTL_MS) return hit.v;
  let out: HighlightProduct[] = [];
  try {
    const rows = await withTenantContext(tenantId, (tx) =>
      tx.product.findMany({ where: { tenantId, id: { in: [...ids] }, ...VISIBLE_PRODUCT, AND: [LISTING_LABEL_RULE] }, select: { id: true, name: true, price: true, currency: true, images: true }, take: 8 }),
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    out = ids.flatMap((id) => {
      const r = byId.get(id);
      return r ? [{ id: r.id, name: r.name, priceLabel: formatPrice(r.price.toString(), r.currency), image: safeImageUrl(r.images[0]) }] : [];
    });
  } catch (err) {
    console.error(`[storefront] product highlights read failed for tenant ${tenantId}`, err);
    return [];
  }
  if (cache.size > 200) cache.clear();
  cache.set(key, { at: now, v: out });
  return out;
}
