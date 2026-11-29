import { NextResponse, type NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withErrorHandling } from "@/lib/with-error-handling";
import { limit } from "@/lib/rate-limit/limit";
import { guardAiByokRoute } from "@/lib/ai/byok/route-guard";
import { AI_PROVIDERS, listKeyStatuses, removeProviderKey, saveProviderKey } from "@/lib/ai/byok/key-service";
import { MasterKeyError } from "@/lib/ai/byok/key-crypto";
import { byokEnforced, type AiProvider } from "@/lib/ai/keys";

// AI BYOK key routes (R-6..R-10). GET: owner/admin/finance read statuses (provider, last4, status; never key material).
// PUT/DELETE: owner only, MFA pipeline, CSRF, rate limited, impersonation rejected for ALL methods, audited without the key.
// The submitted key lives only in local variables: it is never logged, echoed or returned.
const noStore = { "Cache-Control": "no-store" };
const err = (status: number, error: string, message: string, extra: Record<string, unknown> = {}) => NextResponse.json({ error, message, retryable: false, ...extra }, { status, headers: noStore });
const isProvider = (v: unknown): v is AiProvider => typeof v === "string" && (AI_PROVIDERS as string[]).includes(v);

async function getHandler(req: NextRequest) {
  const g = await guardAiByokRoute(req, "read");
  if (!g.ok) return g.response;
  return NextResponse.json({ flagOn: byokEnforced(), canWrite: g.canWrite, keys: await listKeyStatuses(g.tenantId) }, { headers: noStore });
}

async function readJson(req: NextRequest): Promise<Record<string, unknown> | null> {
  // req.json() (not a raw stream read): the CSRF wrapper may already have buffered the body and replaced json() on this request.
  const v = await req.json().catch(() => null);
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

async function putHandler(req: NextRequest) {
  const g = await guardAiByokRoute(req, "write");
  if (!g.ok) return g.response;
  const rl = await limit({ prefix: "ratelimit:ai-keys", key: g.tenantId, limit: 10, windowSec: 600, onError: "closed" });
  if (!rl.success) return err(429, "rate_limited", "Too many attempts. Please wait a few minutes and try again.", { retryAfterSeconds: rl.retryAfterSeconds });
  const body = await readJson(req);
  if (!body || !isProvider(body.provider) || typeof body.key !== "string") return err(400, "validation_error", "Choose a provider and paste a key.");
  try {
    const r = await saveProviderKey({ tenantId: g.tenantId, actor: g.actor, provider: body.provider, key: body.key, model: typeof body.model === "string" ? body.model : null });
    if (!r.ok) return err(422, "key_rejected", r.message, { reason: r.reason });
    return NextResponse.json({ key: r.view }, { headers: noStore });
  } catch (e) {
    if (e instanceof MasterKeyError) return err(503, "key_storage_unavailable", "Key storage is not available right now. Please contact support.", { retryable: false });
    throw e;
  }
}

async function deleteHandler(req: NextRequest) {
  const g = await guardAiByokRoute(req, "write");
  if (!g.ok) return g.response;
  const rl = await limit({ prefix: "ratelimit:ai-keys", key: g.tenantId, limit: 10, windowSec: 600, onError: "closed" });
  if (!rl.success) return err(429, "rate_limited", "Too many attempts. Please wait a few minutes and try again.", { retryAfterSeconds: rl.retryAfterSeconds });
  const body = await readJson(req);
  if (!body || !isProvider(body.provider)) return err(400, "validation_error", "Choose which key to remove.");
  const removed = await removeProviderKey({ tenantId: g.tenantId, actor: g.actor, provider: body.provider });
  return NextResponse.json({ removed }, { headers: noStore });
}

export const GET = withErrorHandling(getHandler);
export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, putHandler));
export const DELETE = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, deleteHandler));
