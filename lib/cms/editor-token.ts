import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import type { Role } from "@prisma/client";
import { withTenantContext } from "@/lib/auth-db";

// Module 17 step 5 (17.1 editor token). The live-editor cookie. It is NOT the preview token: different cookie name, different
// HMAC domain string ("editor-token:v1:"), so a preview token can never verify as an editor token or vice versa.
//
//   cookie : agrosphere_editor_token, httpOnly, SameSite=Lax, Path=/, host-only (no Domain), Secure in production (same rule as preview)
//   payload: { tenantId, userId, sessionVersion, exp <= 60 min }
//   wire   : base64url(payloadJson) + "." + base64url(hmac)
//   NEVER grants write access: every write still goes through a dashboard API with a real session. It only (a) allows framing /
//   edit-mode rendering (HMAC-only check, proxy) and (b) draft visibility, which additionally needs verifyEditorSession()'s DB
//   revocation check (user still on this tenant, allowed role, not blocked, same sessionVersion), cached 30 s per user.
export const EDITOR_COOKIE_NAME = "agrosphere_editor_token";
export const EDITOR_TTL_SECONDS = 60 * 60;
export const EDITOR_MAX_TTL_SECONDS = 60 * 60;
export const EDITOR_ROLES: Role[] = ["tenant_owner", "tenant_admin", "content_manager"];
export const EDITOR_SIGNING_DOMAIN = "editor-token:v1:";

export const EDITOR_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: EDITOR_TTL_SECONDS,
};

export interface EditorTokenPayload {
  tenantId: string;
  userId: string;
  sessionVersion: number;
  exp: number;
}

export function editorSigningSecret(): string {
  const secret = process.env.PREVIEW_TOKEN_SECRET ?? process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") throw new Error("[editor-token] no signing secret configured");
  return "dev-only-insecure-preview-secret";
}

function mac(payloadB64: string): string {
  return createHmac("sha256", editorSigningSecret()).update(`${EDITOR_SIGNING_DOMAIN}${payloadB64}`).digest("base64url");
}

export function signEditorToken(tenantId: string, userId: string, sessionVersion: number, nowMs = Date.now(), ttlSeconds = EDITOR_TTL_SECONDS): string {
  const exp = Math.floor(nowMs / 1000) + Math.min(ttlSeconds, EDITOR_MAX_TTL_SECONDS);
  const payload = Buffer.from(JSON.stringify({ tenantId, userId, sessionVersion, exp })).toString("base64url");
  return `${payload}.${mac(payload)}`;
}

/** Parse a payload that has ALREADY passed signature verification. */
export function parseEditorPayload(json: unknown, nowMs: number): EditorTokenPayload | null {
  if (typeof json !== "object" || json === null) return null;
  const { tenantId, userId, sessionVersion, exp } = json as Record<string, unknown>;
  if (typeof tenantId !== "string" || typeof userId !== "string" || !Number.isInteger(sessionVersion) || typeof exp !== "number") return null;
  if (exp * 1000 <= nowMs) return null;
  if (exp - nowMs / 1000 > EDITOR_MAX_TTL_SECONDS + 5) return null; // never trust a lifetime beyond the cap
  return { tenantId, userId, sessionVersion: sessionVersion as number, exp };
}

/** HMAC + expiry only (no DB). Never throws. Node runtime; the proxy uses verifyEditorTokenEdge from editor-token-edge.ts. */
export function verifyEditorToken(value: string | undefined | null, nowMs = Date.now()): EditorTokenPayload | null {
  if (!value || value.length > 700) return null;
  const dot = value.indexOf(".");
  if (dot <= 0) return null;
  const payloadB64 = value.slice(0, dot);
  const given = Buffer.from(value.slice(dot + 1), "base64url");
  const expected = Buffer.from(mac(payloadB64), "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return parseEditorPayload(JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")), nowMs);
  } catch {
    return null;
  }
}

// ---- DB revocation check, cached 30 s per (tenant,user,sessionVersion) ----
const CACHE_TTL_MS = 30_000;
const CACHE_MAX = 2_000;
const cache = new Map<string, { exp: number; ok: boolean }>();
/** Test hook (17.17 section 9.13). */
export function __resetEditorSessionCache(): void {
  cache.clear();
}

async function stillEntitled(p: EditorTokenPayload): Promise<boolean> {
  const row = await withTenantContext(p.tenantId, (tx) =>
    tx.user.findFirst({ where: { id: p.userId, tenantId: p.tenantId }, select: { roles: true, sessionVersion: true, isBlocked: true } })
  );
  if (!row || row.isBlocked) return false;
  if (row.sessionVersion !== p.sessionVersion) return false;
  return row.roles.some((r) => EDITOR_ROLES.includes(r));
}

/**
 * The editor session for `tenantId`, or null. Valid HMAC + not expired + token tenant === `tenantId` + (cached 30 s) the user is still
 * on that tenant with an allowed role, not blocked, same sessionVersion. A DB error fails CLOSED (null). `token` defaults to the cookie.
 */
export async function verifyEditorSession(tenantId: string, token?: string | null, nowMs = Date.now()): Promise<{ userId: string; exp: number } | null> {
  const raw = token !== undefined ? token : (await cookies()).get(EDITOR_COOKIE_NAME)?.value;
  const p = verifyEditorToken(raw, nowMs);
  if (!p || p.tenantId !== tenantId) return null;
  const key = `${p.tenantId}:${p.userId}:${p.sessionVersion}`;
  const hit = cache.get(key);
  if (hit && hit.exp > nowMs) return hit.ok ? { userId: p.userId, exp: p.exp } : null;
  let ok = false;
  try {
    ok = await stillEntitled(p);
  } catch (err) {
    console.error("[editor-token] revocation lookup failed; denying", err instanceof Error ? err.message : "unknown");
    return null;
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, { exp: nowMs + CACHE_TTL_MS, ok });
  return ok ? { userId: p.userId, exp: p.exp } : null;
}
