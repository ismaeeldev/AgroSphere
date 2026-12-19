// Module 17.4 / 17.12: the shared link validator for tenant-authored links (block buttons, markdown links). Same rule as the announcement link:
// an internal path ("/products") or an https URL. Protocol-relative ("//x"), javascript:, data:, http:, mailto: and every other scheme are refused.
// Pure and client-safe. Printable ASCII only: any control, space, backslash, bidi or zero-width character refuses the whole value.
export const LINK_MAX = 2000;

export function isSafeLink(v: unknown): v is string {
  if (typeof v !== "string" || v.length === 0 || v.length > LINK_MAX) return false;
  if (!/^[\x21-\x7e]+$/.test(v) || v.includes("\\")) return false;
  if (v.startsWith("/")) return !v.startsWith("//");
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.username === "" && u.password === "" && u.hostname.length > 0;
  } catch {
    return false;
  }
}

/** External (leaves the store): an absolute https URL. Internal paths need no special rel. */
export const isExternalLink = (v: string): boolean => v.startsWith("https://");
export const LINK_REL_EXTERNAL = "noopener noreferrer nofollow ugc";
