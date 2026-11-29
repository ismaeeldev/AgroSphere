// F-1021: readable product URLs. The path segment is `<slug>-<id>`; the id (a cuid: lowercase letters and digits, never a hyphen)
// is the only part that resolves the product, so renaming a product never breaks an old link, and an old bare-id URL still
// resolves and is redirected (permanently) to the canonical readable one.

export function productSlug(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return s;
}

/** The canonical path segment for a product: `<slug>-<id>`, or just the id when the name has no usable characters. */
export function productSegment(id: string, name: string): string {
  const slug = productSlug(name);
  return slug ? `${slug}-${id}` : id;
}

export function productPath(id: string, name: string): string {
  return `/products/${productSegment(id, name)}`;
}

/** The product id inside a path segment (bare id or `<slug>-<id>`). Percent-encoding is decoded first. */
export function productIdFromSegment(segment: string): string {
  let s = segment;
  try {
    s = decodeURIComponent(segment);
  } catch {
    /* malformed escape: use as-is, it will not match a product */
  }
  // The seeded demo products use ids like "dm_demo_prd_DEMO-HRB-103": they CONTAIN hyphens, so "everything after the last hyphen" would read
  // "103" and the page would 404. A slug never contains an underscore and a cuid never starts with "dm_", so the id starts at the "dm_" token.
  const demo = /(?:^|-)(dm_[A-Za-z0-9_-]+)$/.exec(s);
  if (demo) return demo[1];
  const i = s.lastIndexOf("-");
  return i === -1 ? s : s.slice(i + 1);
}
