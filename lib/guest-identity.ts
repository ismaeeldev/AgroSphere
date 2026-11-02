import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import type { NextRequest, NextResponse } from "next/server";

// ============================================================================================
// THE CANONICAL `anonymousId` GUEST-IDENTITY MECHANISM — Module 7.4 (Cart), first and only
// implementation in the project. See docs/PROJECT-STATE.md Section 6.
//
// A guest (no logged-in customer session) is identified by a long-lived, signed, httpOnly cookie
// carrying a server-generated UUID. Module 7.4's guest cart is keyed by it (Cart.anonymousId), and
// SRS 5.6a's AI rate-limiting (Module 11.2 chatbot / 11.3 diagnosis — ChatSession.anonymousId,
// DiagnosisRequest.anonymousId) and any later guest-and-auth Storefront feature MUST import THIS
// file — never build a second, parallel cookie/generation scheme. `getOrSetAnonymousId(req, res)`
// is the exact named export Module 11.2's guide expects (it was pre-extracted here so 11.2 has
// nothing to re-extract).
//
// Where it is set: proxy.ts, on the first Storefront request on a tenant subdomain that does not
// already carry a validly-signed value (ensureAnonymousIdOnStorefrontRequest below). Server
// actions that need an identity before proxy has ever run for the browser (should not normally
// happen) fall back to getOrCreateAnonymousIdForAction(), which sets it via next/headers.
//
// Signing: `<uuid>.<base64url HMAC-SHA256(uuid)>`. Signing prevents TAMPERING (a guest cannot
// forge/guess another guest's id to read their cart or borrow their rate-limit budget); it does
// NOT stop a guest from clearing cookies / opening a private window to obtain a fresh id. That is
// an explicit, ACCEPTED limitation (SRS 5.6a "Accepted limitation: anonymousId reset") inherited by
// every consumer: clearing cookies = a fresh, empty guest cart; for AI, the tenant-wide daily cap
// is the real cost backstop. Do not try to "fix" this per consumer.
//
// Cookie scope: host-only (no Domain attribute) — so each tenant subdomain gets its own id, the
// same host-only convention as lib/auth/tenant-auth.ts's session cookie (SRS 5.1.4). Cart rows are
// additionally keyed by tenantId, so even a reused value could never bleed across tenants.
// ============================================================================================

export const ANONYMOUS_ID_COOKIE_NAME = "agrosphere.anonymous-id";

/** 365 days. Long enough that a guest's cart survives closing the browser and coming back weeks later. */
export const ANONYMOUS_ID_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

export const ANONYMOUS_ID_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: ANONYMOUS_ID_MAX_AGE_SECONDS,
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function signingSecret(): string {
  const secret = process.env.ANONYMOUS_ID_SECRET ?? process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("[guest-identity] no signing secret configured (ANONYMOUS_ID_SECRET / AUTH_SECRET / NEXTAUTH_SECRET)");
  }
  return "dev-only-insecure-anonymous-id-secret";
}

function mac(id: string): string {
  // Domain-separated so this HMAC can never be confused with any other token signed with the same secret.
  return createHmac("sha256", signingSecret()).update(`anonymous-id:v1:${id}`).digest("base64url");
}

/** `<uuid>.<signature>` — the raw cookie value. */
export function signAnonymousId(id: string): string {
  return `${id}.${mac(id)}`;
}

/** Returns the UUID if `value` is a well-formed, correctly-signed cookie value; otherwise null. Never throws. */
export function verifyAnonymousIdCookie(value: string | undefined | null): string | null {
  if (!value || value.length > 200) return null;
  const dot = value.indexOf(".");
  if (dot <= 0) return null;
  const id = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  if (!UUID_RE.test(id)) return null;
  try {
    const expected = Buffer.from(mac(id));
    const actual = Buffer.from(sig);
    if (expected.length !== actual.length) return null;
    return timingSafeEqual(expected, actual) ? id : null;
  } catch {
    return null;
  }
}

export function generateAnonymousId(): string {
  return randomUUID();
}

type ResolvedAnonymousId = { id: string; isNew: boolean; cookieValue: string };

function resolveFromCookieValue(raw: string | undefined): ResolvedAnonymousId {
  const existing = verifyAnonymousIdCookie(raw);
  if (existing) return { id: existing, isNew: false, cookieValue: raw! };
  const id = generateAnonymousId();
  return { id, isNew: true, cookieValue: signAnonymousId(id) };
}

/**
 * THE canonical request/response-level accessor (proxy.ts, route handlers). Reads the existing
 * signed cookie if present and valid; otherwise generates a fresh id and sets it on `res`.
 * Returns the resolved id either way. A tampered/garbage cookie is treated as absent (replaced).
 */
export function getOrSetAnonymousId(req: NextRequest, res: NextResponse): string {
  const resolved = resolveFromCookieValue(req.cookies.get(ANONYMOUS_ID_COOKIE_NAME)?.value);
  if (resolved.isNew) res.cookies.set(ANONYMOUS_ID_COOKIE_NAME, resolved.cookieValue, ANONYMOUS_ID_COOKIE_OPTIONS);
  return resolved.id;
}

/**
 * proxy.ts helper, split in two because the cookie must be visible to the SAME request's server
 * components (so the very first Storefront render already has a stable guest identity, not only
 * the next request): call `prepare` before constructing NextResponse.next() (it injects the new
 * cookie into the forwarded request's Cookie header), then `commit` on the response (Set-Cookie).
 */
export function prepareAnonymousIdForProxy(req: NextRequest, requestHeaders: Headers): ResolvedAnonymousId {
  const resolved = resolveFromCookieValue(req.cookies.get(ANONYMOUS_ID_COOKIE_NAME)?.value);
  if (resolved.isNew) {
    const others = (requestHeaders.get("cookie") ?? "")
      .split(";")
      .map((c) => c.trim())
      .filter((c) => c && !c.startsWith(`${ANONYMOUS_ID_COOKIE_NAME}=`));
    others.push(`${ANONYMOUS_ID_COOKIE_NAME}=${resolved.cookieValue}`);
    requestHeaders.set("cookie", others.join("; "));
  }
  return resolved;
}

export function commitAnonymousIdForProxy(res: NextResponse, resolved: ResolvedAnonymousId): void {
  if (resolved.isNew) res.cookies.set(ANONYMOUS_ID_COOKIE_NAME, resolved.cookieValue, ANONYMOUS_ID_COOKIE_OPTIONS);
}

/** Storefront paths only — never the Dashboard (staff) or API routes. */
export function isAnonymousIdPath(pathname: string): boolean {
  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) return false;
  if (pathname === "/api" || pathname.startsWith("/api/")) return false;
  return true;
}

/**
 * Server Components (read-only — they cannot set cookies). Returns the verified id or undefined.
 * proxy.ts guarantees a Storefront request already carries one.
 */
export async function readAnonymousId(): Promise<string | undefined> {
  const { cookies } = await import("next/headers");
  return verifyAnonymousIdCookie((await cookies()).get(ANONYMOUS_ID_COOKIE_NAME)?.value) ?? undefined;
}

/** Server Actions / Route Handlers via next/headers: read, or generate + set if absent/invalid. */
export async function getOrCreateAnonymousIdForAction(): Promise<string> {
  const { cookies } = await import("next/headers");
  const jar = await cookies();
  const resolved = resolveFromCookieValue(jar.get(ANONYMOUS_ID_COOKIE_NAME)?.value);
  if (resolved.isNew) jar.set(ANONYMOUS_ID_COOKIE_NAME, resolved.cookieValue, ANONYMOUS_ID_COOKIE_OPTIONS);
  return resolved.id;
}
