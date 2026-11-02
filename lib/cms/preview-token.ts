import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

// Module 9.6 (SRS 3.10.2a) - the preview-mode token. STANDING REQUIREMENT for every Storefront page
// that renders SectionContent: call getPreviewTenantId() and compare it to the current tenant.
//
//   cookie name : agrosphere_preview_token
//   attributes  : httpOnly, SameSite=Lax, Path=/, host-only (NO Domain attribute), Secure in prod
//   payload     : { tenantId: string, exp: <unix seconds, 15 minutes after issuance> }
//   signature   : HMAC-SHA256 with the project's existing signing secret (same secret/domain-
//                 separation convention as lib/guest-identity.ts - the project's signing utility;
//                 Module 3.1 sessions are NextAuth database sessions, not JWTs, so there is no
//                 separate JWT signer to reuse). Wire format: base64url(payloadJson) + "." + base64url(mac)
//   check       : valid signature AND exp in the future AND payload.tenantId === the current tenant.
//   effect      : SectionContent reads use the latest row per section regardless of publishedAt
//                 (pending draft wins over the live row); otherwise ONLY live published rows.
export const PREVIEW_COOKIE_NAME = "agrosphere_preview_token";
export const PREVIEW_TTL_SECONDS = 15 * 60;

export const PREVIEW_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: PREVIEW_TTL_SECONDS,
};

function signingSecret(): string {
  const secret = process.env.PREVIEW_TOKEN_SECRET ?? process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") throw new Error("[preview-token] no signing secret configured");
  return "dev-only-insecure-preview-secret";
}

function mac(payloadB64: string): string {
  return createHmac("sha256", signingSecret()).update(`preview-token:v1:${payloadB64}`).digest("base64url");
}

export function signPreviewToken(tenantId: string, nowMs = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ tenantId, exp: Math.floor(nowMs / 1000) + PREVIEW_TTL_SECONDS })).toString("base64url");
  return `${payload}.${mac(payload)}`;
}

/** The tenantId the token was issued for, or null if malformed / badly signed / expired. Never throws. */
export function verifyPreviewToken(value: string | undefined | null, nowMs = Date.now()): string | null {
  if (!value || value.length > 600) return null;
  const dot = value.indexOf(".");
  if (dot <= 0) return null;
  const payloadB64 = value.slice(0, dot);
  const given = Buffer.from(value.slice(dot + 1), "base64url");
  const expected = Buffer.from(mac(payloadB64), "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const p: unknown = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (typeof p !== "object" || p === null) return null;
    const { tenantId, exp } = p as { tenantId?: unknown; exp?: unknown };
    if (typeof tenantId !== "string" || typeof exp !== "number") return null;
    if (exp * 1000 <= nowMs) return null;
    return tenantId;
  } catch {
    return null;
  }
}

/** True when the request carries a valid preview token issued for exactly `tenantId`. */
export async function isPreviewActiveFor(tenantId: string): Promise<boolean> {
  const jar = await cookies();
  return verifyPreviewToken(jar.get(PREVIEW_COOKIE_NAME)?.value) === tenantId;
}
