// 17.10 step 10.3b: the "Preview with..." picker contract for templated data pages. The editor canvas loads
//   <public path of the entity>?__edit=1&__entity=<type>:<id>
// `__entity` is NEVER trusted: the type must be one of ENTITY_TYPES, the id must match a strict shape, and resolvePreviewEntity() proves the row
// belongs to THIS tenant (RLS-scoped read) before a path is returned. Anything else yields null (the editor then shows the list page).
import { withTenantContext } from "@/lib/auth-db";

export const ENTITY_TYPES = ["product", "bundle", "case-study", "field-officer"] as const;
export type EntityType = (typeof ENTITY_TYPES)[number];
export const ENTITY_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Page key edited when previewing each entity type. */
export const ENTITY_PAGE_KEY: Record<EntityType, string> = { product: "product-detail", bundle: "bundle-detail", "case-study": "case-studies", "field-officer": "nearby-help" };
const ENTITY_PATH: Record<EntityType, string> = { product: "/products/", bundle: "/bundles/", "case-study": "/case-studies/", "field-officer": "/field-officers/" };

/** Pure parser: "product:abc123" -> { type, id } or null. */
export function parseEntityParam(raw: unknown): { type: EntityType; id: string } | null {
  if (typeof raw !== "string" || raw.length > 90) return null;
  const i = raw.indexOf(":");
  if (i < 1) return null;
  const type = raw.slice(0, i);
  const id = raw.slice(i + 1);
  if (!(ENTITY_TYPES as readonly string[]).includes(type) || !ENTITY_ID_RE.test(id)) return null;
  return { type: type as EntityType, id };
}

/** Pure: the public path of an entity (id already validated). */
export function entityPagePath(type: EntityType, id: string): string {
  return `${ENTITY_PATH[type]}${encodeURIComponent(id)}`;
}

/** Tenant-owned check: true only when the entity exists for `tenantId`. Never throws. */
export async function isTenantOwnedEntity(tenantId: string, type: EntityType, id: string): Promise<boolean> {
  try {
    return await withTenantContext(tenantId, async (tx) => {
      switch (type) {
        case "product": return !!(await tx.product.findFirst({ where: { id, tenantId }, select: { id: true } }));
        case "bundle": return !!(await tx.bundle.findFirst({ where: { id, tenantId }, select: { id: true } }));
        case "case-study": return !!(await tx.caseStudy.findFirst({ where: { id, tenantId }, select: { id: true } }));
        case "field-officer": return !!(await tx.officerTenantListing.findFirst({ where: { id, tenantId, isActive: true }, select: { id: true } }));
      }
    });
  } catch {
    return false;
  }
}

/** Parse + ownership check -> the canvas path, or null when the picker value is malformed or not this tenant's. */
export async function resolvePreviewEntity(tenantId: string, raw: unknown): Promise<{ type: EntityType; id: string; pageKey: string; path: string } | null> {
  const e = parseEntityParam(raw);
  if (!e || !(await isTenantOwnedEntity(tenantId, e.type, e.id))) return null;
  return { ...e, pageKey: ENTITY_PAGE_KEY[e.type], path: entityPagePath(e.type, e.id) };
}
