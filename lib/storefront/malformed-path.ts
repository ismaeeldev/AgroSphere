/** True when a URL path contains percent-encoding that cannot be decoded (e.g. `%E0%A4%A`), or that decodes to a NUL byte
 *  (`/products/%00`: Postgres rejects 0x00 in text, which surfaced as a 500). Next.js answers such paths with a 500; they are client errors (400). */
export function hasMalformedPercentEncoding(pathname: string): boolean {
  if (!pathname.includes("%")) return false;
  try {
    return decodeURIComponent(pathname).includes("\u0000");
  } catch {
    return true;
  }
}
