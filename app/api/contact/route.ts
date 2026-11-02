import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withCsrfCheck } from "@/lib/csrf";
import { checkContactRateLimit } from "@/lib/contact-rate-limit";
import { resend, FROM_ADDRESS, escapeHtml } from "@/lib/resend";

// Same "no dedicated config yet" scoping as Module 4.5's PLATFORM_OWNER_NOTIFICATION_EMAIL.
const PLATFORM_OWNER_NOTIFICATION_EMAIL =
  process.env.PLATFORM_OWNER_NOTIFICATION_EMAIL ?? "owner@agrosphere.com";

const TURNSTILE_SECRET_KEY = process.env.TURNSTILE_SECRET_KEY ?? "";

const contactSchema = z.object({
  name: z.string().trim().min(2).max(100),
  company: z.string().trim().max(150).optional().or(z.literal("")),
  email: z.string().trim().email().max(200),
  message: z.string().trim().min(10).max(2000),
  turnstileToken: z.string().min(1),
});

// Independently verifies the Turnstile token server-side against Cloudflare's own verification
// API — never trusted from the client alone, since a client-side-only check is trivially
// bypassable by hitting this route directly.
async function verifyTurnstile(token: string, ip: string): Promise<boolean> {
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret: TURNSTILE_SECRET_KEY, response: token, remoteip: ip }),
  });
  const data = (await res.json().catch(() => null)) as { success?: boolean } | null;
  return data?.success === true;
}

async function handler(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";

  const withinLimit = await checkContactRateLimit(ip);
  if (!withinLimit) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: "Too many requests. Please try again shortly.",
        retryable: true,
        retryAfterSeconds: 60,
      },
      { status: 429 }
    );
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
  const subject = trimmedCompany ? `New inquiry from ${trimmedCompany}` : "New general inquiry";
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
    `INSERT INTO "SupportTicket" (id, "tenantId", type, "submittedBy", subject, body, "createdAt", "updatedAt")
     VALUES ($1, NULL, 'pre_sales', $2, $3, $4, NOW(), NOW())`,
    ticketId,
    email,
    subject,
    body
  );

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
    await resend.emails.send({
      from: FROM_ADDRESS,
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
export const POST = withCsrfCheck(null, handler);
