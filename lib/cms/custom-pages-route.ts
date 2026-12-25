import { NextRequest, NextResponse } from "next/server";
import { guardCmsRoute } from "./route-guard";
import { limit } from "@/lib/rate-limit/limit";
import type { CustomPageError } from "./custom-pages";

// Module 17 / 17.13: shared plumbing of the /api/dashboard/pages/custom routes (17.17 s5): guardCmsRoute (owner / admin / content_manager), Origin required,
// 30/min/user shared by every route in the family, {error:{code,message,fields?}} bodies, bounded JSON bodies.
export const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers: { "Cache-Control": "no-store", ...headers } });
export const ok = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
export const pageError = (e: CustomPageError) => fail(e.status, e.code, e.message, e.fields ? { fields: e.fields } : {});

export async function gate(req: NextRequest, mutating: boolean): Promise<{ ok: true; tenantId: string; userId: string; actor: { id: string; name: string } } | { ok: false; response: NextResponse }> {
  if (mutating && !req.headers.get("origin")) return { ok: false, response: fail(403, "invalid_origin", "Missing Origin header.") };
  const guard = await guardCmsRoute(req);
  if (!guard.ok) return { ok: false, response: guard.response };
  const rl = await limit({ prefix: "ratelimit:m17-custom-pages", key: `${guard.tenantId}:${guard.userId}`, limit: 30, windowSec: 60, onError: "memory", logTag: "m17-custom-pages" });
  if (!rl.success) {
    const retry = Math.max(1, Math.ceil(rl.retryAfterSeconds));
    return { ok: false, response: fail(429, "rate_limited", "Too many requests. Wait a moment and try again.", { retryAfterSeconds: retry }, { "Retry-After": String(retry) }) };
  }
  return { ok: true, tenantId: guard.tenantId, userId: guard.userId, actor: { id: guard.actor.id, name: guard.actor.nameSnapshot } };
}

const MAX_BODY = 8 * 1024;
export async function readJsonBody(req: NextRequest, allowEmpty = false): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  const text = await req.text().catch(() => "");
  if (text.length > MAX_BODY) return { ok: false, response: fail(413, "payload_too_large", "The request is too large.") };
  if (!text.trim()) return allowEmpty ? { ok: true, body: {} } : { ok: false, response: fail(400, "validation", "Invalid request body.") };
  try {
    const v: unknown = JSON.parse(text);
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("shape");
    return { ok: true, body: v as Record<string, unknown> };
  } catch {
    return { ok: false, response: fail(400, "validation", "Invalid request body.") };
  }
}

export const ID_PARAM_RE = /^[a-z0-9]{8,32}$/;
