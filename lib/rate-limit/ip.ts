// Module 14.1 - THE client-IP helper (generalised from 10.3's nearbyClientIp, which now delegates here).
//
// SECURITY-REVIEW L-2: forwarded-for style headers are client-controlled unless a trusted proxy overwrites them. They are therefore
// honoured ONLY when the deployment declares it sits behind such a proxy: VERCEL=1 (set by the platform) or TRUST_PROXY=1 (operator
// asserts the fronting proxy overwrites x-forwarded-for / x-real-ip). Otherwise (local dev, `next start` exposed directly, any
// unknown host) every request maps to ONE constant identity, so rotating a spoofed header can never mint fresh rate-limit buckets.
// Cost of the safe default: without a trusted proxy all clients share one per-IP bucket (fail-safe, never fail-open). Next's App
// Router exposes no socket address to handlers, so a per-connection identity is not available here. Outside production the constant is
// "unknown", which the diagnosis per-IP limiter deliberately does not limit (keeps local dev usable); in production it is UNTRUSTED_IP.
// Per-account / per-session buckets are unaffected. See docs/REDIS-KEY-NAMESPACE.md.
export const UNTRUSTED_IP = "untrusted-direct";

export function isTrustedProxy(env: Record<string, string | undefined> = process.env): boolean {
  return env.VERCEL === "1" || env.TRUST_PROXY === "1";
}

export function clientIp(h: { get(name: string): string | null }, env: Record<string, string | undefined> = process.env): string {
  if (!isTrustedProxy(env)) return env.NODE_ENV === "production" ? UNTRUSTED_IP : "unknown";
  const first = (v: string | null) => v?.split(",")[0]?.trim() || "";
  // x-vercel-forwarded-for is set only by Vercel; honour it only on Vercel itself.
  const vercel = env.VERCEL === "1" ? first(h.get("x-vercel-forwarded-for")) : "";
  return vercel || first(h.get("x-real-ip")) || first(h.get("x-forwarded-for")) || "unknown";
}

/**
 * F-2782: in production without a trusted proxy every visitor shares ONE per-IP bucket (see above), so the 6th contact message or sign-up in a window blocks
 * everyone. That is safe but self-inflicted. Returns the warning to log at startup, or null when the setup is fine (or not production).
 */
export function proxyTrustWarning(env: Record<string, string | undefined> = process.env): string | null {
  if (env.NODE_ENV !== "production" || isTrustedProxy(env)) return null;
  return "[rate-limit] NODE_ENV=production but neither VERCEL=1 nor TRUST_PROXY=1 is set: every client shares one per-IP rate-limit bucket (contact, sign-up, diagnosis limits will block everybody together). Set TRUST_PROXY=1 only if your reverse proxy overwrites x-forwarded-for / x-real-ip.";
}
