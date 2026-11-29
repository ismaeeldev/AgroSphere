import type { CounterStore } from "./store";

// Module 14.1 (SRS 5.6) - the proxy.ts (Next 16 "middleware") abuse-throttling layer. Pure decision function + a
// sliding-window counter over the injectable CounterStore, so it is fully testable with a fake store.
//
// Design rules: cheap (one Redis round trip, only for rule-matched requests), FAIL OPEN on any store error or timeout
// (never take the site down), and NEVER throttle static assets, health checks or machine-to-machine callers
// (/api/inngest, /api/webhooks/*: Stripe and Inngest call from shared IPs; signature verification is their guard).
// Defaults are deliberately generous: they stop floods, the per-route limiters enforce the tight SRS values.
export interface EdgeRule {
  name: string;
  match: (path: string, method: string) => boolean;
  limit: number;
  windowSec: number;
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const AUTH_PATHS = /^\/api\/(auth\/(credentials-login|reset-password)|platform-auth\/(credentials-login|reset-password)|customer\/(login|signup|verify-email))/;

export const EDGE_RULES: EdgeRule[] = [
  { name: "auth", match: (p, m) => m === "POST" && AUTH_PATHS.test(p), limit: 60, windowSec: 900 },
  { name: "contact", match: (p, m) => m === "POST" && p === "/api/contact", limit: 30, windowSec: 900 },
  { name: "nearby", match: (p) => p.startsWith("/api/storefront/field-officers"), limit: 300, windowSec: 60 },
  { name: "checkout", match: (p, m) => m === "POST" && p.startsWith("/api/storefront/checkout"), limit: 60, windowSec: 600 },
  { name: "api", match: (p, m) => p.startsWith("/api/") && MUTATING.has(m), limit: 600, windowSec: 60 },
];

const STATIC_EXT = /\.(?:svg|png|jpe?g|gif|webp|avif|ico|css|js|map|woff2?|ttf|otf|txt|xml|webmanifest)$/i;

export function isEdgeSkipped(pathname: string): boolean {
  return (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml" ||
    pathname.startsWith("/api/inngest") ||
    pathname.startsWith("/api/webhooks") ||
    pathname.startsWith("/api/health") ||
    pathname === "/health" ||
    pathname === "/healthz" ||
    // NextAuth internals are polled by the UI and are not abuse surfaces.
    /^\/api\/auth\/(session|csrf|providers|callback|signin|signout|error|verify-request)/.test(pathname) ||
    // A static-looking suffix must never exempt an API path: a dynamic segment (/api/dashboard/products/<id>.js) can end in anything.
    (!pathname.startsWith("/api/") && STATIC_EXT.test(pathname))
  );
}

export function matchEdgeRule(pathname: string, method: string): EdgeRule | null {
  if (isEdgeSkipped(pathname)) return null;
  return EDGE_RULES.find((r) => r.match(pathname, method.toUpperCase())) ?? null;
}

/** Sliding-window approximation: weighted previous bucket + current bucket (two keys, TTL 2 windows). */
export async function slidingWindowHit(
  store: CounterStore,
  key: string,
  limit: number,
  windowSec: number,
  nowMs: number,
): Promise<{ success: boolean; retryAfterSeconds: number }> {
  const bucket = Math.floor(nowMs / (windowSec * 1000));
  const elapsed = (nowMs % (windowSec * 1000)) / (windowSec * 1000);
  const curKey = `${key}:${bucket}`;
  const cur = await store.incr(curKey);
  if (cur === 1) await store.expire(curKey, windowSec * 2);
  const prevRaw = store.get ? await store.get(`${key}:${bucket - 1}`) : 0;
  const prev = Number(prevRaw ?? 0) || 0;
  const estimated = prev * (1 - elapsed) + cur;
  if (estimated <= limit) return { success: true, retryAfterSeconds: 0 };
  return { success: false, retryAfterSeconds: Math.max(1, Math.ceil(windowSec * (1 - elapsed))) };
}

export type EdgeDecision =
  | { action: "allow"; rule: string | null; reason?: "skipped" | "no-rule" | "store-error" | "ok" }
  | { action: "limit"; rule: string; retryAfterSeconds: number };

export interface EdgeInput {
  pathname: string;
  method: string;
  ip: string;
  /** Tenant scope (host) so one tenant's traffic cannot consume another's budget. */
  scope: string;
  /** userId / anonymousId when known (e.g. from a cookie); IP is always part of the key. */
  identity?: string;
  store: CounterStore;
  now?: number;
  timeoutMs?: number;
}

export async function decideEdgeLimit(i: EdgeInput): Promise<EdgeDecision> {
  if (isEdgeSkipped(i.pathname)) return { action: "allow", rule: null, reason: "skipped" };
  const rule = matchEdgeRule(i.pathname, i.method);
  if (!rule) return { action: "allow", rule: null, reason: "no-rule" };
  const key = `ratelimit:edge:${rule.name}:${i.scope}:${i.identity ?? i.ip}`;
  const timeoutMs = i.timeoutMs ?? 300;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const res = await Promise.race([
      slidingWindowHit(i.store, key, rule.limit, rule.windowSec, i.now ?? Date.now()),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("edge rate-limit timeout")), timeoutMs);
      }),
    ]);
    return res.success ? { action: "allow", rule: rule.name, reason: "ok" } : { action: "limit", rule: rule.name, retryAfterSeconds: res.retryAfterSeconds };
  } catch (err) {
    console.error("[edge-rate-limit] store error/timeout; failing open", err instanceof Error ? err.message : err);
    return { action: "allow", rule: rule.name, reason: "store-error" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
