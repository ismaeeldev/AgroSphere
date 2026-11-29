// Abuse protection for anonymous visitors (R-24, T-22): per-visitor AND per-IP hourly limits, stricter for guests, and the company
// owner may only TIGHTEN the per-visitor number. Runs only with AI_BYOK_ENFORCED on and never for the demo tenant (section 11).
import { limit } from "@/lib/rate-limit/limit";
import type { CounterStore } from "@/lib/rate-limit/store";

export const VISITOR_DEFAULTS = {
  guest: { perVisitorPerHour: 20, perIpPerHour: 40 },
  customer: { perVisitorPerHour: 60, perIpPerHour: 120 },
} as const;
export const VISITOR_WINDOW_SEC = 3600;
export const VISITOR_LIMIT_MESSAGE = "You have asked a lot of questions in a short time. Please try again a little later.";

/** Effective per-visitor limit: the default for the visitor kind, tightened (never loosened) by the owner's setting. */
export function effectiveVisitorLimit(kind: "guest" | "customer", ownerPerHour: number | null): number {
  const base = VISITOR_DEFAULTS[kind].perVisitorPerHour;
  if (ownerPerHour === null || !Number.isInteger(ownerPerHour) || ownerPerHour < 1) return base;
  return Math.min(base, ownerPerHour);
}

/**
 * F-3309 / F-2716: a per-IP ceiling that applies in EVERY key mode (the cookie-keyed throttle can be dropped by a script). Generous on purpose
 * (a village behind one shared address must keep working, F-2745); it only stops a script minting fresh identities.
 */
export const IP_CHAT_PER_HOUR = 120;
export const IP_SESSION_PER_HOUR = 60;
export async function checkIpCeiling(i: { tenantId: string; ip: string; bucket: "chat" | "session"; store?: CounterStore }): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const session = i.bucket === "session";
  const r = await limit({ prefix: "ratelimit:ai-ip", key: `${i.tenantId}:${i.ip}${session ? ":session" : ""}`, limit: session ? IP_SESSION_PER_HOUR : IP_CHAT_PER_HOUR, windowSec: VISITOR_WINDOW_SEC, onError: "memory", store: i.store, logTag: "ai-ip" });
  return r.success ? { allowed: true, retryAfterSeconds: 0 } : { allowed: false, retryAfterSeconds: r.retryAfterSeconds };
}

export async function checkVisitorLimits(i: { tenantId: string; kind: "guest" | "customer"; visitorId: string; ip: string; ownerPerHour: number | null; store?: CounterStore }): Promise<{ allowed: boolean; retryAfterSeconds: number; by?: "visitor" | "ip" }> {
  const d = VISITOR_DEFAULTS[i.kind];
  const v = await limit({ prefix: "ratelimit:ai-visitor", key: `${i.tenantId}:${i.visitorId}`, limit: effectiveVisitorLimit(i.kind, i.ownerPerHour), windowSec: VISITOR_WINDOW_SEC, onError: "memory", store: i.store, logTag: "ai-visitor" });
  if (!v.success) return { allowed: false, retryAfterSeconds: v.retryAfterSeconds, by: "visitor" };
  const p = await limit({ prefix: "ratelimit:ai-ip", key: `${i.tenantId}:${i.ip}`, limit: d.perIpPerHour, windowSec: VISITOR_WINDOW_SEC, onError: "memory", store: i.store, logTag: "ai-ip" });
  if (!p.success) return { allowed: false, retryAfterSeconds: p.retryAfterSeconds, by: "ip" };
  return { allowed: true, retryAfterSeconds: 0 };
}
