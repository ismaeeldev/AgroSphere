// Open-redirect prevention per SRS 5.1.9a's exact validation rule. Every ?redirect= parameter
// accepted anywhere (login, signup, staff invite acceptance) must pass this check — a single
// leading slash, explicitly rejecting protocol-relative URLs (//evil.com) and anything with a
// scheme (http:, https:, javascript:). A naive `startsWith('/')` check is explicitly insufficient
// — SRS 5.1.9a calls this out directly — since it still accepts `//evil.com` (the browser treats
// a leading `//` as protocol-relative, i.e. same-scheme cross-origin).
const SAFE_REDIRECT_PATTERN = /^\/(?!\/)/;

export function isValidRedirectTarget(target: string | null | undefined): target is string {
  if (!target) return false;
  if (target.trim() === "") return false;

  // Reject control characters (tabs, newlines, etc.) that some URL parsers normalize away before
  // scheme-sniffing — a target like "/\t/evil.com" or one containing URL-encoded slashes that
  // would decode to "//evil.com" must be rejected on the RAW string, not after any decoding this
  // function might otherwise be tempted to perform (decoding here would just reintroduce the
  // exact normalization-dependent vulnerability class SRS 5.1.9a warns about).
  if (/[\x00-\x1f]/.test(target)) return false;

  // Reject anything that would decode (via a downstream URL-decode step some client/browser
  // behavior might perform) to a protocol-relative or scheme-bearing target — checked on the raw,
  // un-decoded string since we never decode it ourselves, but a literal "%2F%2F" prefix or a
  // backslash (which some browsers silently normalize to forward slash) is itself suspicious.
  if (/^\/\\/.test(target) || target.toLowerCase().startsWith("/%2f%2f")) return false;

  if (!SAFE_REDIRECT_PATTERN.test(target)) return false;

  // Dot-segment bypass: "/.//evil.com" passes the pattern above, but URL path normalization collapses the "/./" and
  // leaves "//evil.com", which a downstream router/redirect helper may then treat as protocol-relative. Normalize with the
  // platform URL parser against a dummy origin and require the result to stay a same-origin, single-slash path.
  try {
    const u = new URL(target, "http://same-origin.invalid");
    if (u.origin !== "http://same-origin.invalid" || u.pathname.startsWith("//")) return false;
  } catch {
    return false;
  }
  return true;
}

// Round-trip helper for login <-> signup links: keeps a VALID ?returnTo= on the sibling auth page so
// checkout -> login -> "Create one free" -> signup still lands back on /checkout. Invalid values are dropped.
// SRS 5.1.2/5.1.9a literally name the param `?redirect=`; the build standardised on `?returnTo=`. Both are read (returnTo wins) and both go through isValidRedirectTarget.
export function readRequestedRedirect(search: string): string | null {
  const p = new URLSearchParams(search);
  return p.get("returnTo") ?? p.get("redirect");
}

export function withReturnTo(path: string, search: string): string {
  const requested = readRequestedRedirect(search);
  return isValidRedirectTarget(requested) ? `${path}?returnTo=${encodeURIComponent(requested)}` : path;
}
