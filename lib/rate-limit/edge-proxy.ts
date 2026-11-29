import { getRedisStore } from "./store";
import { decideEdgeLimit } from "./edge";
import { clientIp } from "./ip";
import { rateLimitedResponse } from "./response";
import { limit } from "./limit";

// Module 14.1 - thin proxy.ts adapter. Returns a 429/503 Response, or null to continue. Never throws.
//
// SD-414 policy (documented, intentional):
//  - Upstash env absent in NON-production (local dev): disabled, the site works without Redis.
//  - Upstash env absent in PRODUCTION: logged loudly once per process (misconfiguration); general pages stay available (fail open),
//    AUTH routes (login, credential, password-reset, MFA endpoints) fail CLOSED with 503 so a missing limiter can never expose
//    credential stuffing. (lib/deploy/startup-env.ts should also refuse to boot without the vars.)
//  - Redis error at request time: general pages fail open (availability); auth routes use a per-process fallback counter per IP (F-2031).
const AUTH_PATH = /^\/(?:api\/auth\/(?:credentials-login|reset-password|forgot-password|mfa)|api\/super-admin\/auth|super-admin\/login|dashboard\/login|login|api\/(?:dashboard|super-admin)\/(?:auth|mfa)\/)/i;

export function isAuthPath(pathname: string): boolean {
  return AUTH_PATH.test(pathname);
}

// F-1651: one tenant must not be able to starve the others. On top of the per-IP edge limits, every tenant host has an AGGREGATE budget of API requests
// per minute (all visitors together), so a flash sale or a crawler spread over many addresses is capped per tenant, not just per address.
// Dashboards, webhooks, background-job endpoints and static assets are not counted. Fails open (availability) when the limiter errors.
export const TENANT_API_BUDGET_PER_MIN = Math.max(100, Number(process.env.TENANT_API_BUDGET_PER_MIN) || 6000);
export function countsAgainstTenantBudget(pathname: string): boolean {
  return pathname.startsWith("/api/") && !/^\/api\/(?:dashboard|super-admin|inngest|webhooks|auth|health|impersonation)/.test(pathname);
}

// F-2031: when the shared store errors, auth routes keep a per-process fallback counter per IP instead
// of refusing everyone (fail closed) or allowing unlimited guesses (fail open). Per instance, so it is a
// floor, not a global limit; it still stops a single address from brute-forcing during a Redis outage.
export const AUTH_FALLBACK_MAX = 30;
export const AUTH_FALLBACK_WINDOW_MS = 10 * 60 * 1000;
const authFallbackHits = new Map<string, number[]>();
export function authFallbackDecision(ip: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
  if (authFallbackHits.size > 50_000) authFallbackHits.clear();
  const recent = (authFallbackHits.get(ip) ?? []).filter((ts) => now - ts < AUTH_FALLBACK_WINDOW_MS);
  if (recent.length >= AUTH_FALLBACK_MAX) {
    authFallbackHits.set(ip, recent);
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((recent[0] + AUTH_FALLBACK_WINDOW_MS - now) / 1000)) };
  }
  recent.push(now);
  authFallbackHits.set(ip, recent);
  return { allowed: true, retryAfterSeconds: 0 };
}

let warned = false;
function unavailable(): Response {
  return new Response(JSON.stringify({ error: "service_unavailable", message: "Rate limiting is unavailable; please retry shortly.", retryable: true }), {
    status: 503,
    headers: { "content-type": "application/json", "Retry-After": "30" },
  });
}

export async function edgeThrottle(
  req: { headers: { get(n: string): string | null }; method: string; nextUrl: { pathname: string } },
  scope: string,
): Promise<Response | null> {
  // `next dev` only: a remote Redis adds a round trip (and, past its 300 ms deadline, a logged failure) to every request while protecting nothing
  // on a developer machine. Set EDGE_RATE_LIMIT_IN_DEV=1 to exercise the limiter locally. Production and tests are unaffected.
  if (process.env.NODE_ENV === "development" && process.env.EDGE_RATE_LIMIT_IN_DEV !== "1") return null;
  const auth = isAuthPath(req.nextUrl.pathname);
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    if (process.env.NODE_ENV !== "production") return null;
    if (!warned) {
      warned = true;
      console.error("[edge-rate-limit] PRODUCTION without UPSTASH_REDIS_REST_URL/TOKEN: edge rate limiting is OFF (auth routes fail closed)");
    }
    return auth && process.env.ROOT_DOMAIN && !/^localhost(:\d+)?$/.test(process.env.ROOT_DOMAIN) ? unavailable() : null;
  }
  try {
    const d = await decideEdgeLimit({
      pathname: req.nextUrl.pathname,
      method: req.method,
      ip: clientIp(req.headers),
      scope,
      store: getRedisStore(),
    });
    if (d.action === "limit") return rateLimitedResponse(d.retryAfterSeconds);
    // F-2031: decideEdgeLimit fails open on a store error; auth routes must not lose their edge limit with it.
    if (d.reason === "store-error" && auth) {
      const f = authFallbackDecision(clientIp(req.headers));
      if (!f.allowed) return rateLimitedResponse(f.retryAfterSeconds);
    }
    if (countsAgainstTenantBudget(req.nextUrl.pathname)) {
      const b = await limit({ prefix: "ratelimit:tenant-budget", key: scope, limit: TENANT_API_BUDGET_PER_MIN, windowSec: 60, onError: "open", logTag: "tenant-budget" });
      if (!b.success) return rateLimitedResponse(b.retryAfterSeconds);
    }
    return null;
  } catch (err) {
    console.error(`[edge-rate-limit] store error, failing ${auth ? "closed" : "open"}`, err instanceof Error ? err.name : "unknown");
    if (!auth) return null;
    let ip = "unknown";
    try {
      ip = clientIp(req.headers);
    } catch {
      /* keep the shared "unknown" bucket */
    }
    const f = authFallbackDecision(ip);
    return f.allowed ? null : rateLimitedResponse(f.retryAfterSeconds);
  }
}
