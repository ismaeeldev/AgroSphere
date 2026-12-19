// Module 17 step 0 shared helpers: normalise storefront HTML into a deterministic string and fetch a route as a fixed anonymous guest.
// Used by scripts/module17/module17-baseline.mts (writes goldens) and tests/module17-editor/module17-golden.test.mts (compares). Never regenerate goldens casually (17.17 §3).
import { request as httpRequest } from "node:http";
import { signAnonymousId } from "../../lib/guest-identity";

export const GOLDEN_SUBDOMAIN = "m17base";
/** Fixed guest id: a valid UUID v4 so the proxy accepts the signed cookie and never mints a fresh one. */
export const FIXED_ANON_ID = "00000000-0000-4000-8000-000000000017";
export const ANON_COOKIE = `agrosphere.anonymous-id=${signAnonymousId(FIXED_ANON_ID)}`;

export function hostFor(base: string): string {
  const u = new URL(base);
  return `${GOLDEN_SUBDOMAIN}.${u.hostname}:${u.port}`;
}
export function tenantBase(base: string): string {
  const u = new URL(base);
  return `${u.protocol}//${GOLDEN_SUBDOMAIN}.${u.hostname}:${u.port}`;
}

export function slugOf(route: string): string {
  const s = route.replace(/^\//, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s === "" ? "home" : s;
}

/** Removes everything that legitimately differs between two renders of the same page (nonces, hashed assets, build ids, tokens, time). */
export function normalise(html: string): string {
  let h = html.replace(/\r\n/g, "\n");
  h = h.replace(/\snonce="[^"]*"/g, ' nonce=""');
  h = h.replace(/\snonce=[^\s>]+/g, " nonce=");
  h = h.replace(/<meta name="csp-nonce"[^>]*>/g, "");
  // inline <script> bodies (flight data, hydration payloads, JSON-LD stays: it is content) -> removed; external scripts keep their tag
  h = h.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/g, (m, attrs: string, body: string) => {
    if (/\bsrc=/.test(attrs)) return `<script${attrs}></script>`;
    if (/type="application\/ld\+json"/.test(attrs)) return `<script${attrs}>${body.replace(ISO, "{TS}")}</script>`;
    return `<script${attrs}></script>`;
  });
  // hashed static asset paths and build id
  h = h.replace(/\/_next\/static\/[^"')\s?]+/g, (p) => "/_next/static/" + p.replace(/^\/_next\/static\//, "").replace(/[A-Za-z0-9_-]{8,}(?=\.(js|css|woff2?|map|png|jpg|svg|ico)|\/)/g, "{H}"));
  h = h.replace(/\/_next\/image\?[^"'\s]*/g, (p) => p.replace(/&amp;(w|q)=\d+/g, "&amp;$1={N}"));
  h = h.replace(/\?dpl=[^"'&\s]+/g, "?dpl={D}").replace(/data-dpl-id="[^"]*"/g, 'data-dpl-id=""');
  h = h.replace(/"buildId":"[^"]*"/g, '"buildId":"{B}"').replace(/\bbuildId=[^"&\s]+/g, "buildId={B}");
  // CSRF / form tokens
  h = h.replace(/(name="(?:csrf[^"]*|_csrf|csrfToken|authenticity_token)"[^>]*\svalue=")[^"]*"/gi, '$1{CSRF}"');
  h = h.replace(/(<meta name="csrf[^"]*" content=")[^"]*"/gi, '$1{CSRF}"');
  // timestamps
  h = h.replace(ISO, "{TS}");
  h = h.replace(/\b(?:data-(?:timestamp|time|now)|datetime)="[^"]*"/g, (m) => m.split("=")[0] + '="{TS}"');
  // Next streams <head> tags in a run-dependent order (meta/link/script/style race): sort the head's top-level tags and drop exact duplicates.
  const HEAD_TAG = /<(?:title|style|script)\b[^>]*>[\s\S]*?<\/(?:title|style|script)>|<(?:meta|link|base)\b[^>]*>/g;
  h = h.replace(/<head>([\s\S]*?)<\/head>/, (_m, inner: string) => {
    const tags = inner.match(HEAD_TAG) ?? [];
    return `<head>${[...new Set(tags)].sort().join("")}${inner.replace(HEAD_TAG, "")}</head>`;
  });
  h = h.replace(/></g, ">\n<");
  // React Suspense streaming scaffolding depends on timing (resolved inline vs fallback + template + $RC swap): drop it, and compare the
  // remaining markup as a SORTED bag of lines (streaming also reorders chunks). Element/attribute/text add, remove or change is still caught.
  const SCAFFOLD = /^(?:<template id="[BPS]:|<div hidden id="S:|<svg aria-hidden="true" style="display:none" id="S:|<!--\$\??-->|<!--\/\$-->|<\/template>$|<\/[a-z0-9-]+>$|<script nonce=>$|<link rel="preload" href="\/_next\/static\/[^>]*>$)/;
  h = h.replace(/\b(id|aria-controls|aria-labelledby|aria-describedby|for)="(?:_R_|:R)[^"]*"/g, '$1="{ID}"');
  return h.split("\n").map((l) => l.trim()).filter((l) => l && !SCAFFOLD.test(l)).sort().join("\n");
}
const ISO = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?/g;

export interface Fetched { status: number; location: string | null; html: string; ttfbMs: number; totalMs: number }

export function fetchRoute(base: string, route: string): Promise<Fetched> {
  const u = new URL(base);
  const t0 = performance.now();
  // node fetch cannot resolve *.localhost nor override Host: connect to 127.0.0.1 and send the tenant Host header ourselves.
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port: Number(u.port), path: route, method: "GET", headers: { host: hostFor(base), cookie: ANON_COOKIE, "accept-language": "en-US,en;q=0.9", accept: "text/html", "accept-encoding": "identity" } }, (res) => {
      const ttfbMs = performance.now() - t0;
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, location: (res.headers.location as string | undefined) ?? null, html: Buffer.concat(chunks).toString("utf8"), ttfbMs, totalMs: performance.now() - t0 }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end();
  });
}

export function goldenText(f: Fetched): string {
  const loc = f.location ? ` location=${f.location.replace(/^https?:\/\/[^/]+/, "")}` : "";
  return `<!-- status=${f.status}${loc} -->\n${normalise(f.html)}\n`;
}
