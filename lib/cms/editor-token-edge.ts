// Module 17 step 5: edge-safe (Web Crypto, no node:crypto / next/headers / Prisma) HMAC-ONLY verifier for proxy.ts. Same wire format and
// signing domain as lib/cms/editor-token.ts. HMAC alone is enough to ALLOW FRAMING; draft visibility additionally needs the DB
// revocation check (verifyEditorSession) on the node runtime. Constants are duplicated on purpose to keep this file import-free.
const DOMAIN = "editor-token:v1:";
const MAX_TTL_SECONDS = 60 * 60;

function secret(): string | null {
  const s = process.env.PREVIEW_TOKEN_SECRET ?? process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (s) return s;
  return process.env.NODE_ENV === "production" ? null : "dev-only-insecure-preview-secret";
}

function b64urlToBytes(s: string): Uint8Array | null {
  try {
    const b = atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="));
    return Uint8Array.from(b, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** { tenantId, userId, sessionVersion, exp } if signature + expiry are valid, else null. Never throws. */
export async function verifyEditorTokenEdge(
  value: string | undefined | null,
  nowMs = Date.now()
): Promise<{ tenantId: string; userId: string; sessionVersion: number; exp: number } | null> {
  try {
    const key = secret();
    if (!key || !value || value.length > 700) return null;
    const dot = value.indexOf(".");
    if (dot <= 0) return null;
    const payloadB64 = value.slice(0, dot);
    const given = b64urlToBytes(value.slice(dot + 1));
    if (!given) return null;
    const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    // subtle.verify compares in constant time
    const ok = await crypto.subtle.verify("HMAC", k, given as BufferSource, new TextEncoder().encode(`${DOMAIN}${payloadB64}`));
    if (!ok) return null;
    const raw = b64urlToBytes(payloadB64);
    if (!raw) return null;
    const p = JSON.parse(new TextDecoder().decode(raw)) as Record<string, unknown>;
    const { tenantId, userId, sessionVersion, exp } = p;
    if (typeof tenantId !== "string" || typeof userId !== "string" || !Number.isInteger(sessionVersion) || typeof exp !== "number") return null;
    if (exp * 1000 <= nowMs || exp - nowMs / 1000 > MAX_TTL_SECONDS + 5) return null;
    return { tenantId, userId, sessionVersion: sessionVersion as number, exp };
  } catch {
    return null;
  }
}
