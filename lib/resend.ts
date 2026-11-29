import { Resend } from "resend";
import { prisma } from "@/lib/prisma";
import { logEmailSend } from "@/lib/email-log";
import { filterSuppressed } from "@/lib/email-suppression";
import { limit } from "@/lib/rate-limit/limit";
import { applyDemoEmailPolicy, applyStagingEmailPolicy, currentEmailTenant, isDemoTenantCached, type EmailPayload } from "@/lib/demo/email-policy";

export const resend = new Resend(process.env.RESEND_API_KEY);

/** F-707: sends per store per UTC day (env TENANT_EMAIL_DAILY_CAP, default 2000, clamped 50..100000). */
export function tenantEmailDailyCap(raw: string | undefined = process.env.TENANT_EMAIL_DAILY_CAP): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) ? Math.min(100_000, Math.max(50, n)) : 2000;
}

/** D-009: header-safe subject: no CR/LF/U+2028/9 or other control characters (a tenant-chosen store name is interpolated into many subjects), bounded to 200 code points. */
export function cleanEmailSubject(v: unknown): string {
  const flat = String(v ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/ {2,}/g, " ").trim();
  return Array.from(flat).slice(0, 200).join("");
}

// Module 15.4: demo-tenant email redirection (see lib/demo/email-policy.ts). Patched once here so every caller is covered.
const originalSend = resend.emails.send.bind(resend.emails);
resend.emails.send = (async (payload: Parameters<typeof originalSend>[0], options?: Parameters<typeof originalSend>[1]) => {
  if (payload && typeof (payload as { subject?: unknown }).subject === "string") (payload as { subject: string }).subject = cleanEmailSubject((payload as { subject?: unknown }).subject);
  // Module 15.1: staging email sandbox - only STAGING_EMAIL_ALLOWLIST recipients are ever delivered to (see lib/demo/email-policy.ts).
  const staged = applyStagingEmailPolicy(process.env.NEXT_PUBLIC_IS_STAGING === "true", payload as unknown as EmailPayload);
  if (!staged) return { data: { id: "staging-suppressed" }, error: null };
  payload = staged as unknown as typeof payload;
  // F-1696: never mail an address that hard-bounced or complained (shared sender reputation). A fully suppressed send is a quiet success; a database error fails open.
  if (payload && (typeof (payload as { to?: unknown }).to === "string" || Array.isArray((payload as { to?: unknown }).to))) {
    const { send, skipped } = await filterSuppressed((payload as unknown as { to: string | string[] }).to).catch(() => ({ send: null as string[] | null, skipped: [] as string[] }));
    if (send && skipped.length > 0) {
      if (send.length === 0) return { data: { id: "suppressed" }, error: null };
      payload = { ...payload, to: send } as typeof payload;
    }
  }
  const tenantId = currentEmailTenant();
  // F-707: one tenant must not burn the shared sending domain's reputation (or quota) for everybody: a daily cap of sends per tenant. Over the cap the send
  // fails like any provider error, so the outbox retries it with backoff on a later day. Redis trouble never blocks mail (fail open).
  if (tenantId) {
    const cap = tenantEmailDailyCap();
    const rl = await limit({ prefix: "ratelimit:tenant-email", key: tenantId, limit: cap, windowSec: 86_400, onError: "open" }).catch(() => null);
    if (rl && !rl.success) return { data: null, error: { name: "rate_limit_exceeded", message: `Daily email cap of ${cap} reached for this store`, statusCode: 429 } } as never;
  }
  if (tenantId) {
    const isDemo = await isDemoTenantCached(tenantId, async (id) => (await prisma.tenant.findUnique({ where: { id }, select: { isDemo: true } }))?.isDemo === true).catch(() => false);
    if (isDemo) {
      const next = applyDemoEmailPolicy(true, payload as unknown as EmailPayload);
      if (!next) return { data: { id: "demo-suppressed" }, error: null };
      return originalSend(next as unknown as Parameters<typeof originalSend>[0], options);
    }
  }
  return originalSend(payload, options);
}) as typeof resend.emails.send;
// Super Admin audit C: delivery log (wraps the policy-patched send above; best effort, no bodies).
const policySend = resend.emails.send;
resend.emails.send = (async (payload: Parameters<typeof policySend>[0], options?: Parameters<typeof policySend>[1]) => {
  try {
    const res = await policySend(payload, options);
    void logEmailSend(payload as unknown as { to?: unknown; subject?: unknown }, res as never);
    return res;
  } catch (e) {
    void logEmailSend(payload as unknown as { to?: unknown; subject?: unknown }, null, e);
    throw e;
  }
}) as typeof resend.emails.send;

// Placeholder "from" address for all transactional email until Module 0.8's real domain
// verification is wired into a dedicated config — reset emails are the first real consumer.
// `RESEND_FROM` overrides it, so dev can use Resend's test sender (onboarding@resend.dev) until the
// real domain is verified.
export const FROM_ADDRESS = process.env.RESEND_FROM || "AgroSphere <no-reply@agrosphere.com>";

type SendEmailPayload = { to: string | string[]; subject: string; html: string; /** Resend dedupes a repeated send with the same key for 24h (retry-safe jobs). */ idempotencyKey?: string; /** DEC-4: custom headers, e.g. List-Unsubscribe + List-Unsubscribe-Post (RFC 8058) on marketing mail. */ headers?: Record<string, string>; /** F-1097: file attachments (e.g. the invoice PDF on the delivered email). */ attachments?: { filename: string; content: Buffer }[] };

// Real bug found during Module 5.2's build: the Resend SDK (v6) does NOT throw on an API-level
// failure (invalid key, unverified sender domain, rate limit) — `resend.emails.send()` resolves
// to `{ data: null, error: {...} }`. Every `try { await resend.emails.send(...) } catch` in this
// codebase therefore silently treated a failed send as a success. Any caller that needs to KNOW
// whether the email actually went out (e.g. the tenant-approval invite email, whose failure must
// set Tenant.inviteEmailFailedAt) must use this wrapper, which converts that resolved error into
// a real thrown Error.
/** F-2445: a plain-text alternative for an HTML body (spam scoring and text-only mail clients). Tags are dropped, breaks kept, entities decoded. */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function sendEmailOrThrow(payload: SendEmailPayload): Promise<{ id: string }> {
  const { idempotencyKey, ...body } = payload;
  const { data, error } = await resend.emails.send({ from: FROM_ADDRESS, text: htmlToText(body.html), ...body }, idempotencyKey ? { idempotencyKey } : undefined);
  if (error || !data) {
    throw new Error(`Resend send failed: ${error ? `${error.name}: ${error.message}` : "no data returned"}`);
  }
  return { id: data.id };
}

// Every `html` email body that interpolates user-submitted content (a Contact form message, a
// signup applicant's company/owner name, etc.) MUST pass that content through this first — these
// routes accept fully attacker-controlled input by design (public, unauthenticated forms), and
// raw interpolation into an email's `html` field is a genuine HTML-injection vector into whatever
// renders the recipient's inbox, not just a defense-in-depth nicety.
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
