// Module 14.4 - nonce-based Content-Security-Policy (SRS 0.2 csp.ts / 5.23 security-headers row).
// Pure and edge-safe (Web Crypto only). Wired from proxy.ts; the nonce reaches the render layer via the `x-nonce` request header.
//
// Deliberate non-permissiveness: NO 'unsafe-eval' in production and NO 'unsafe-inline' for scripts or <style> elements.
// - script-src: 'self' + per-request nonce + 'strict-dynamic' (so nonced Next bootstrap chunks may load further chunks).
// - style-src (elements): 'self' + nonce (+ one pinned hash for sonner's runtime-injected <style>, see SONNER_STYLE_HASH).
// - style-src-attr 'unsafe-inline': React `style={{}}` props SSR as style="" attributes (Radix/recharts/framer). Attribute
//   styles cannot execute script; this is the standard, accepted relaxation. Tenant theme CSS is NOT an attribute: it is an
//   enumerated, validated-token <style nonce> (lib/theme), so it needs no `style-src` widening.
export type CspInterface = "marketing" | "super-admin" | "dashboard" | "storefront";

/** sha256 of the CSS string sonner injects at runtime via document.createElement('style'). Test fails if sonner changes. */
export const SONNER_STYLE_HASH = "'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY='";

/** sha256 of the EMPTY string: sonner inserts its <style> element empty, then appends the CSS text; Chrome checks the empty insertion first and reported a (harmless) violation on every page. Allows only an empty style element. */
export const EMPTY_STYLE_HASH = "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='";

export const CSP_REPORT_PATH = "/api/csp-report";

export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const CLOUDINARY = "https://res.cloudinary.com";
// Signed (expiring) downloads of AUTHENTICATED assets come from the Admin-API host (private_download_url), e.g. the Diagnosis Log thumbnails.
const CLOUDINARY_SIGNED = "https://api.cloudinary.com";
const OSM_TILES = ["https://tile.openstreetmap.org", "https://*.tile.openstreetmap.org"];
const ARCGIS_TILES = "https://server.arcgisonline.com";
const NOMINATIM = "https://nominatim.openstreetmap.org";
const TURNSTILE = "https://challenges.cloudflare.com";
// 17.12 video block: privacy-enhanced embed hosts ONLY, storefront interface only (CSP is per request, so this applies storefront-wide, not per page).
export const VIDEO_FRAME_HOSTS = ["https://www.youtube-nocookie.com", "https://player.vimeo.com"] as const;
const STRIPE_REDIRECT = ["https://checkout.stripe.com", "https://connect.stripe.com"];

/** Origin of the browser Sentry ingest (from NEXT_PUBLIC_SENTRY_DSN), or null. Only then is connect-src widened (14.3 + 14.4). */
export function sentryConnectOrigin(dsn = process.env.NEXT_PUBLIC_SENTRY_DSN): string | null {
  try {
    if (!dsn) return null;
    const u = new URL(dsn);
    return u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
}

export interface CspOptions {
  dev?: boolean;
  sentryDsn?: string;
  /** Module 17: same-origin framing for an editor canvas response (frame-ancestors 'self'). */
  frameAncestorsSelf?: boolean;
  /** Module 17: the editor shell may embed the storefront (frame-src 'self'). */
  frameSrcSelf?: boolean;
}

export function buildCspHeader(nonce: string, iface: CspInterface, opts: CspOptions = {}): string {
  const dev = opts.dev ?? process.env.NODE_ENV !== "production";
  const script = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"];
  if (iface === "marketing") script.push(TURNSTILE); // ignored by strict-dynamic browsers; fallback for older ones
  if (dev) script.push("'unsafe-eval'"); // React dev tooling / HMR only; never in production

  const img = ["'self'", "data:", "blob:"];
  const connect = ["'self'"];
  const frame: string[] = [];
  const form = ["'self'"];

  if (iface !== "super-admin") img.push(CLOUDINARY);
  if (iface === "storefront") {
    img.push(...OSM_TILES, ARCGIS_TILES); // Leaflet tiles (Nearby Help 10.3)
    connect.push(NOMINATIM); // Nearby Help client-side geocode
    frame.push(...VIDEO_FRAME_HOSTS);
    form.push(...STRIPE_REDIRECT); // Checkout hands off to hosted Stripe (a redirect from a same-origin form post counts)
  }
  if (iface === "dashboard") img.push(CLOUDINARY_SIGNED);
  if (iface === "dashboard") form.push(...STRIPE_REDIRECT); // Connect onboarding / dashboard login links
  if (iface === "marketing") {
    connect.push(TURNSTILE);
    frame.push(TURNSTILE); // Turnstile widget iframe on the contact form
  }
  if (opts.frameSrcSelf) frame.push("'self'");
  const sentryOrigin = sentryConnectOrigin(opts.sentryDsn ?? process.env.NEXT_PUBLIC_SENTRY_DSN);
  if (sentryOrigin) connect.push(sentryOrigin); // browser error reports (only when a DSN is configured)
  if (dev) connect.push("ws:", "wss:"); // HMR websocket

  const d: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": script,
    "style-src": ["'self'", `'nonce-${nonce}'`, SONNER_STYLE_HASH, EMPTY_STYLE_HASH],
    "style-src-attr": ["'unsafe-inline'"],
    "img-src": img,
    "font-src": ["'self'", "data:"],
    "connect-src": connect,
    "frame-src": frame.length ? frame : ["'none'"],
    "media-src": ["'self'", "blob:", ...(iface === "super-admin" ? [] : [CLOUDINARY])],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": form,
    "frame-ancestors": [opts.frameAncestorsSelf ? "'self'" : "'none'"],
    "report-uri": [CSP_REPORT_PATH],
  };
  const parts = Object.entries(d).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (!dev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}

/** "enforce" (default) or "report-only" (kill-switch / staged rollout via CSP_MODE). */
export function cspHeaderName(mode = process.env.CSP_MODE): "Content-Security-Policy" | "Content-Security-Policy-Report-Only" {
  return mode === "report-only" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy";
}

/** Same host classification proxy.ts uses, as a pure function (edge cases unit-tested). */
export function detectInterface(host: string, pathname: string, rootDomain: string, platformHost: string): CspInterface {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (h === rootDomain) return "marketing";
  if (h === platformHost) return "super-admin";
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/") || pathname.startsWith("/api/dashboard/")) return "dashboard";
  return "storefront";
}
