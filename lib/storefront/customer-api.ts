import { clientIp as sharedClientIp } from "@/lib/rate-limit/ip";
import { NextResponse, type NextRequest } from "next/server";
import { getCachedTenant } from "@/lib/tenant-cache";
import { classifyStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { tenantSessionCookie } from "@/lib/auth/tenant-auth";
import type { TenantSession } from "@/lib/auth/tenant-credentials";

// Module 7.5 — shared plumbing for the Storefront customer auth API routes (app/api/customer/*).

/** The ONE login-failure message (Module 7.5 step 4 / UI Reference): identical for every cause. */
export const INVALID_LOGIN_MESSAGE = "Incorrect email or password.";

/** The ONE genuine-duplicate signup message (also reused verbatim by Module 10.5's email change). */
export const ACCOUNT_EXISTS_MESSAGE = "An account with this email already exists";

export type CustomerApiTenant ={ tenantId: string; subdomain: string };

/**
 * The tenant whose user pool this request may touch. NEVER from the request body: proxy.ts's
 * x-tenant-subdomain (only proxy sets it — sanitizedHeaders strips client copies), re-resolved
 * through Module 3.2's getCachedTenant (SRS 5.1.5 defense-in-depth), and only for an ACTIVE store
 * — a suspended / soft-deleted storefront accepts no logins or signups (SRS 2.2.3).
 */
export async function resolveCustomerApiTenant(req: NextRequest): Promise<CustomerApiTenant | null> {
  const subdomain = req.headers.get("x-tenant-subdomain");
  if (!subdomain) return null;
  const tenant = await getCachedTenant(subdomain);
  if (classifyStorefrontTenant(tenant) !== "active" || !tenant) return null;
  return { tenantId: tenant.tenantId, subdomain };
}

export function clientIp(req: NextRequest): string {
  return sharedClientIp(req.headers);
}

// Control (C0/C1), zero-width, bidi and invisible-format code points, built from numeric ranges so no
// raw U+2028/2029 ever sits inside a regex literal (that is a syntax error).
const UNSAFE_EMAIL_CHARS = new RegExp(
  "[" +
    [[0x0, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x2064], [0xfeff, 0xfeff]]
      .map(([a, b]) => String.fromCharCode(a) + "-" + String.fromCharCode(b))
      .join("") +
    "]"
);

/** Customer emails are stored and matched trimmed + lower-cased (signup and login both apply this). */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // NFKC first so composed/decomposed and fullwidth forms of one address are ONE account everywhere
  // (signup, login, resend, reset). Control / zero-width / bidi characters are refused: a NUL byte
  // otherwise reaches Postgres and turns a validation error into a 500.
  const email = raw.normalize("NFKC").trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  if (UNSAFE_EMAIL_CHARS.test(email)) return null;
  // Deliberately simple (local@domain.tld, no spaces) — the real proof of an address is the
  // verification email, not a regex.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function apiError(status: number, error: string, message: string, retryable = false) {
  return NextResponse.json({ error, message, retryable }, { status });
}

export function setTenantSessionCookie(res: NextResponse, session: TenantSession): void {
  res.cookies.set(tenantSessionCookie.name, session.sessionToken, {
    ...tenantSessionCookie.options,
    expires: session.expires,
  });
}
