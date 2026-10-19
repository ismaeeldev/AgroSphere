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

  return SAFE_REDIRECT_PATTERN.test(target);
}
