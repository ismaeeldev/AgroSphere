import { platformInbox } from "@/lib/notifications/platform-inbox";
import { clientIp } from "@/lib/rate-limit/ip";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withCsrfCheck } from "@/lib/csrf";
import { checkContactRateLimit } from "@/lib/contact-rate-limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { sendEmailOrThrow, escapeHtml } from "@/lib/resend";
import { withErrorHandling } from "@/lib/with-error-handling";
import { isAbuseReport, abuseDeadline } from "@/lib/support/abuse-report";
import { computeBusinessHoursDeadline, SLA_HOURS } from "@/lib/support/business-hours";

// Same "no dedicated config yet" scoping as Module 4.5's PLATFORM_OWNER_NOTIFICATION_EMAIL.
const PLATFORM_OWNER_NOTIFICATION_EMAIL = platformInbox() ?? ""; // F-011: no placeholder in production

const TURNSTILE_SECRET_KEY = process.env.TURNSTILE_SECRET_KEY ?? "";

// Name/company feed the ticket subject and an email subject line: collapse CR/LF (and Unicode line separators) so
// they can never inject a header or a second line into either.
const oneLine = (s: string) => s.replace(/[\r\n\u2028\u2029]+/g, " ").trim();

const contactSchema = z.object({
  name: z.string().transform(oneLine).pipe(z.string().min(2).max(100)),
  company: z.string().transform(oneLine).pipe(z.string().max(150)).optional().or(z.literal("")),
  email: z.string().trim().email().max(200),
  message: z.string().trim().min(10).max(2000),
  turnstileToken: z.string().min(1),
});

// Independently verifies the Turnstile token server-side against Cloudflare's own verification
// API — never trusted from the client alone, since a client-side-only check is trivially
// bypassable by hitting this route directly.
async function verifyTurnstile(token: string, ip: string): Promise<boolean> {
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret: TURNSTILE_SECRET_KEY, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json().catch(() => null)) as { success?: boolean } | null;
    return data?.success === true;
  } catch {
    // Verifier unreachable / timed out: fail closed with the normal "try again" answer, not a 500.
    return false;
  }
}

async function handler(req: NextRequest) {
  const ip = clientIp(req.headers);

  const withinLimit = await checkContactRateLimit(ip);
  if (!withinLimit) {
    // Module 14.1: the one standard 429; the real wait is the 5-per-15-min window (lib/contact-rate-limit.ts).
    return rateLimitedResponse(15 * 60, "Too many requests. Please try again shortly.") as NextResponse;
  }

  const json = await req.json().catch(() => null);
  const parsed = contactSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "validation_error", message: "Please fill in all required fields correctly.", retryable: false },
      { status: 400 }
    );
  }

  const { name, company, email, message, turnstileToken } = parsed.data;

  // A CAPTCHA/bot-check failure is a validation-class error per SRS 5.22a — not retryable with
  // the same token, the client must re-complete the widget.
  const turnstileOk = await verifyTurnstile(turnstileToken, ip);
  if (!turnstileOk) {
    return NextResponse.json(
      { error: "captcha_failed", message: "We couldn't verify you're human — please try again.", retryable: false },
      { status: 400 }
    );
  }

  const trimmedCompany = company?.trim();
  // Never render literal "undefined"/"null" into the subject line — company is genuinely
  // optional (an individual farmer asking a general question has none).
  // F-1672: the public /report form prefixes the message "[Abuse report]": those tickets are labelled in the subject and get a 48-hour (calendar) first-response clock.
  const isAbuse = isAbuseReport(message);
  const subject = isAbuse ? `ABUSE REPORT from ${name}` : trimmedCompany ? `New inquiry from ${trimmedCompany}` : "New general inquiry";
  const body = trimmedCompany ? `Company: ${trimmedCompany}\n\n${message}` : message;

  // This INSERT only succeeds because of the pre_sales_anonymous_insert RLS policy
  // (prisma/migrations/20261020080000_support_ticket_anonymous_presales_insert) — a genuinely
  // anonymous request with zero tenant/platform session context.
  //
  // REAL BUG, found via live testing: Prisma's prisma.supportTicket.create() always performs an
  // implicit `RETURNING`, and Postgres's RLS applies the table's SELECT-eligible policy to a
  // RETURNING clause too — not just the INSERT policy's own WITH CHECK. Since tenant_isolation's
  // USING clause evaluates to NULL (not true) for an anonymous zero-context session, create()
  // failed with "new row violates row-level security policy" even though the INSERT itself was
  // genuinely permitted. Confirmed empirically: the identical INSERT succeeds the instant
  // RETURNING is dropped. The correct fix is NOT to add a SELECT policy granting anonymous
  // visibility into pre_sales tickets (that would let any visitor read every ticket via a direct
  // query elsewhere) — it's to avoid requesting the row back at all, since this route doesn't
  // need it. $executeRawUnsafe issues a plain INSERT with no RETURNING.
  // crypto.randomUUID(), not Prisma's usual cuid() — this is the one raw-SQL insert in the
  // project generating its own id client-side (every other model lets Prisma's query engine
  // assign a cuid via @default(cuid())). `id` is a plain String primary key with no format
  // constraint beyond uniqueness, so a UUID is fully valid here; it just won't visually match
  // other SupportTicket rows' cuid shape in a raw DB browse.
  const ticketId = crypto.randomUUID();
  await prisma.$executeRawUnsafe(
    `INSERT INTO "SupportTicket" (id, "tenantId", type, "submittedBy", subject, body, "slaBreachAt", "createdAt", "updatedAt")
     VALUES ($1, NULL, 'pre_sales', $2, $3, $4, $5, NOW(), NOW())`,
    ticketId,
    email,
    subject,
    body,
    // SD-130: pre-sales tickets carry the same first-response SLA clock as tenant tickets (normal priority).
    isAbuse ? abuseDeadline() : computeBusinessHoursDeadline(new Date(), SLA_HOURS.normal)
  );
  // SD-130: acknowledgement to the enquirer (best effort; never fails the submission).
  try {
    // F-022: sendEmailOrThrow throws on a Resend { error }; the old bare call treated a rejected send as success.
    await sendEmailOrThrow({
      to: email,
      subject: "We received your enquiry",
      html: `<p>Hi ${escapeHtml(name)},</p><p>Thanks for contacting AgroSphere. We received your message and will reply by email within ${SLA_HOURS.normal} business hours.</p><p>Reference: ${escapeHtml(ticketId)}</p>`,
    });
  } catch (err) {
    console.error(`Failed to send enquiry acknowledgement for ticket ${ticketId}:`, err);
  }

  // Platform-staff notification — a simple Resend email for now; the real Super Admin
  // ticket-queue UI is Module 13's job. Every field below is fully attacker-controlled (a
  // public, unauthenticated form) — escapeHtml() prevents HTML/script injection into the
  // platform owner's actual inbox rendering, a real vector a raw-template-literal email body
  // would otherwise leave open (subject lines are plain text, not HTML-rendered, so left as-is).
  //
  // The ticket is already committed above — a Resend failure here must not surface as a
  // submission error to the visitor (their ticket genuinely exists and will be triaged; they
  // just won't trigger an immediate staff notification). Swallow and log rather than let an
  // unhandled rejection 500 the response for a side-effect that already succeeded.
  try {
    if (!PLATFORM_OWNER_NOTIFICATION_EMAIL) throw new Error("platform_inbox_not_configured");
    await sendEmailOrThrow({
      to: PLATFORM_OWNER_NOTIFICATION_EMAIL,
      subject: `New pre-sales inquiry: ${name}`,
      html: `<p>New Contact form submission.</p><ul><li>Name: ${escapeHtml(name)}</li><li>Email: ${escapeHtml(email)}</li><li>Company: ${escapeHtml(trimmedCompany || "(not provided)")}</li></ul><p>${escapeHtml(message)}</p>`,
    });
  } catch (err) {
    console.error(`Failed to send platform-owner notification for ticket ${ticketId}:`, err);
  }

  return NextResponse.json({ ok: true });
}

// null — Marketing Site root-domain route, no tenant subdomain context. Routes through
// verifyOriginMatchesMarketingRoot internally (lib/csrf.ts), same helper Module 4.5 originates.
export const POST = withErrorHandling(withCsrfCheck(null, handler));
