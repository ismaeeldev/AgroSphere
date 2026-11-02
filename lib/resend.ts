import { Resend } from "resend";

export const resend = new Resend(process.env.RESEND_API_KEY);

// Placeholder "from" address for all transactional email until Module 0.8's real domain
// verification is wired into a dedicated config — reset emails are the first real consumer.
// `RESEND_FROM` overrides it, so dev can use Resend's test sender (onboarding@resend.dev) until the
// real domain is verified.
export const FROM_ADDRESS = process.env.RESEND_FROM || "AgroSphere <no-reply@agrosphere.com>";

type SendEmailPayload = { to: string | string[]; subject: string; html: string };

// Real bug found during Module 5.2's build: the Resend SDK (v6) does NOT throw on an API-level
// failure (invalid key, unverified sender domain, rate limit) — `resend.emails.send()` resolves
// to `{ data: null, error: {...} }`. Every `try { await resend.emails.send(...) } catch` in this
// codebase therefore silently treated a failed send as a success. Any caller that needs to KNOW
// whether the email actually went out (e.g. the tenant-approval invite email, whose failure must
// set Tenant.inviteEmailFailedAt) must use this wrapper, which converts that resolved error into
// a real thrown Error.
export async function sendEmailOrThrow(payload: SendEmailPayload): Promise<{ id: string }> {
  const { data, error } = await resend.emails.send({ from: FROM_ADDRESS, ...payload });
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
