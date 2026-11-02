// Module 9.2 (SRS 3.7.1) — the ONE definition of "is this case study's Product link still live?".
// PURE and side-effect free: no session, no tenant, no database, no Dashboard-only imports, so the
// Dashboard editor/list AND the later Storefront case-study page (Module 10.2) call this exact
// function rather than re-deriving the archived check.
//
// Live = a product is linked and it has not been archived. When it is NOT live, callers show the
// "Product Used" name/image WITHOUT a Buy Now link (the OrderItem-style read-only snapshot idea).

export interface ProductLinkInput {
  archivedAt: Date | string | null;
}

export function isProductLinkLive(product: ProductLinkInput | null | undefined): boolean {
  if (!product) return false;
  return product.archivedAt === null || product.archivedAt === undefined;
}
