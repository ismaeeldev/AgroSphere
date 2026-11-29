import { payloadTooLarge } from "./errors";

// SECURITY-REVIEW L-8: app-level request body cap, enforced centrally by withErrorHandling (every API route is wrapped).
//   - JSON routes: 1 MB default; auth routes (login, reset, signup, verify-email, mfa): 64 KB.
//   - Other non-JSON bodies (text/plain, urlencoded, no content-type) get the same cap (D-010). Multipart uploads and csp-report are NOT
//     touched here: they keep their dedicated streaming limits (readBodyCapped).
// The check uses the declared Content-Length (cheap, before any parsing). A request that omits it (chunked) is still bounded by the
// hosting platform (Vercel: 4.5 MB); handler tests that build Request objects without the header are unaffected.
export const JSON_BODY_LIMIT = 1_000_000;
export const AUTH_BODY_LIMIT = 64 * 1024;
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const AUTH_PATH = /^\/api\/(auth|platform-auth|platform\/mfa)\/|^\/api\/customer\/(login|signup|verify-email|reset|forgot)/;

/** D-010: every body type is capped here EXCEPT multipart (streamed with its own 5 MB cap by the upload routes) and csp-report (own 8 KB cap). */
function isCappedType(type: string): boolean {
  return !type.includes("multipart/") && !type.includes("csp-report");
}

export function bodyLimitFor(pathname: string): number {
  return AUTH_PATH.test(pathname) ? AUTH_BODY_LIMIT : JSON_BODY_LIMIT;
}

/** Throws ApiError 413 payload_too_large when a request declares a body above its cap. */
export function assertBodyWithinCap(req: unknown): void {
  const r = req as { method?: string; url?: string; headers?: { get(n: string): string | null } } | undefined;
  if (!r?.headers || !MUTATING.has((r.method ?? "").toUpperCase())) return;
  if (!isCappedType((r.headers.get("content-type") ?? "").toLowerCase())) return;
  const declared = Number(r.headers.get("content-length"));
  if (!Number.isFinite(declared) || declared <= 0) return;
  let pathname = "";
  try {
    pathname = new URL(r.url ?? "", "http://x").pathname;
  } catch {}
  if (declared > bodyLimitFor(pathname)) throw payloadTooLarge("The request body is too large.");
}

/**
 * D-002: a chunked JSON request (no Content-Length) bypassed the cap above. Reads such a body with a streaming cap and
 * replaces json()/text()/arrayBuffer() on this request instance with the buffered copy. No-op for anything else.
 */
export async function capUndeclaredJsonBody(req: unknown): Promise<void> {
  const r = req as Request | undefined;
  if (!r || typeof r.headers?.get !== "function" || !MUTATING.has((r.method ?? "").toUpperCase()) || !r.body) return;
  if (!isCappedType((r.headers.get("content-type") ?? "").toLowerCase())) return;
  const declared = Number(r.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > 0) return; // already checked synchronously
  let pathname = "";
  try {
    pathname = new URL(r.url ?? "", "http://x").pathname;
  } catch {}
  const { readBodyCapped, BodyTooLargeError } = await import("./rag/read-body");
  let bytes: Uint8Array;
  try {
    bytes = (await readBodyCapped(r as never, bodyLimitFor(pathname))).bytes;
  } catch (e) {
    if (e instanceof BodyTooLargeError) throw payloadTooLarge("The request body is too large.");
    throw e;
  }
  const text = () => Promise.resolve(new TextDecoder().decode(bytes));
  Object.defineProperties(r, {
    text: { value: text, configurable: true },
    json: { value: async () => JSON.parse(await text()), configurable: true },
    arrayBuffer: { value: () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), configurable: true },
  });
}
