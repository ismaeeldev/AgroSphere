import { AsyncLocalStorage } from "node:async_hooks";
import { DEMO_EMAIL_REDIRECT_ENV } from "./constants";

// Module 15.4 (SRS 5.22.1a) - outbound email from the demo tenant is REDIRECTED to a platform-controlled inbox (so staff can
// still see what WOULD have been sent), never delivered to the address a demo visitor typed. If no redirect inbox is configured
// the message is suppressed (never sent to the original recipient either way).
//
// Mechanism: lib/resend.ts patches resend.emails.send once, centrally (every module's Resend call, including sendEmailOrThrow,
// goes through it). The patch applies this policy only when the async context names a tenant (`withEmailTenant`) AND that tenant
// is isDemo = true; a call with no tenant context, or for a real tenant, is passed through untouched.
export interface EmailPayload { to: string | string[]; subject: string; html: string; [k: string]: unknown }

const store = new AsyncLocalStorage<{ tenantId: string }>();
export const withEmailTenant = <T>(tenantId: string, fn: () => T): T => store.run({ tenantId }, fn);
export const currentEmailTenant = (): string | undefined => store.getStore()?.tenantId;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Pure. Returns the payload to actually send, or null to suppress. */
export function applyDemoEmailPolicy<P extends EmailPayload>(isDemo: boolean, p: P, redirectTo: string | undefined = process.env[DEMO_EMAIL_REDIRECT_ENV]): P | null {
  if (!isDemo) return p;
  const inbox = (redirectTo ?? "").trim();
  if (!inbox) return null;
  const original = (Array.isArray(p.to) ? p.to : [p.to]).join(", ");
  const { cc: _cc, bcc: _bcc, ...rest } = p as P & { cc?: unknown; bcc?: unknown };
  void _cc; void _bcc;
  return {
    ...(rest as P),
    to: inbox,
    subject: `[DEMO] ${p.subject}`,
    html: `<p style="background:#f4f4f5;padding:8px;font-size:12px">Demo tenant email - redirected. Original recipient(s): ${esc(original)}</p>${p.html}`,
  };
}

/**
 * Module 15.1 - staging email sandbox. Pure. On a staging deployment (NEXT_PUBLIC_IS_STAGING === "true") a message is only delivered
 * to recipients named in STAGING_EMAIL_ALLOWLIST (comma-separated addresses, or "@domain" entries); everyone else is dropped, and
 * a message with no allowed recipient is suppressed (null). Empty allowlist on staging = everything suppressed (fail closed).
 * Outside staging the payload passes through untouched.
 */
export function applyStagingEmailPolicy<P extends EmailPayload>(isStaging: boolean, p: P, allowlist: string | undefined = process.env.STAGING_EMAIL_ALLOWLIST): P | null {
  if (!isStaging) return p;
  const rules = (allowlist ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const ok = (addr: string) => {
    const a = addr.trim().toLowerCase();
    const bare = /<([^>]+)>/.exec(a)?.[1] ?? a;
    return rules.some((r) => (r.startsWith("@") ? bare.endsWith(r) : bare === r));
  };
  const to = (Array.isArray(p.to) ? p.to : [p.to]).filter(ok);
  if (to.length === 0) return null;
  const { cc: _cc, bcc: _bcc, ...rest } = p as P & { cc?: unknown; bcc?: unknown };
  void _cc; void _bcc;
  return { ...(rest as P), to: Array.isArray(p.to) ? to : to[0] };
}

const cache = new Map<string, { v: boolean; at: number }>();
const TTL_MS = 60_000;
/** Cached tenant isDemo lookup (injectable for tests). */
export async function isDemoTenantCached(tenantId: string, lookup: (id: string) => Promise<boolean>, now = Date.now()): Promise<boolean> {
  const hit = cache.get(tenantId);
  if (hit && now - hit.at < TTL_MS) return hit.v;
  const v = await lookup(tenantId);
  cache.set(tenantId, { v, at: now });
  return v;
}
export const _clearDemoEmailCache = () => cache.clear();
