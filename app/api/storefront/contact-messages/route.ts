import { NextRequest, NextResponse } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { withTenantContext } from "@/lib/auth-db";
import { limit } from "@/lib/rate-limit/limit";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { apiError, clientIp, resolveCustomerApiTenant } from "@/lib/storefront/customer-api";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { contactMessageSchema } from "@/lib/support-inbox/shared";
import { withErrorHandling } from "@/lib/with-error-handling";
import { INCIDENT_PREFIX, isIncidentSubject } from "@/lib/support-inbox/incident";

// POST /api/storefront/contact-messages - the storefront contact form's submit target. Public (guests may write);
// tenant comes ONLY from the subdomain and a suspended / deleted store is refused (same as the other storefront
// routes). Signed-in customers of this store are linked via customerId. 5 per 15 min per IP per store.
async function notifyIncident(tenantId: string, subject: string, name: string, email: string): Promise<void> {
  const staff = await withTenantContext(tenantId, (tx) => tx.user.findMany({ where: { tenantId, roles: { hasSome: ["tenant_owner", "tenant_admin", "order_manager"] } }, select: { email: true } }));
  if (staff.length === 0) return;
  const { sendIndividually } = await import("@/lib/notifications/send-individually");
  const { escapeHtml } = await import("@/lib/resend");
  await sendIndividually(staff.map((s) => s.email), `Product incident reported: ${subject.replace(INCIDENT_PREFIX, "").trim() || "see inbox"}`, `<p>A customer reported a problem after using a product.</p><p><strong>${escapeHtml(subject)}</strong><br/>From: ${escapeHtml(name)} (${escapeHtml(email)})</p><p>Open Support inbox in your dashboard to read it and reply. Record the lot number and keep the product if possible.</p>`);
}

// F-2778: every new message reaches the store's staff by e-mail (best effort; the message is already saved). The old code only
// counted the row on the dashboard, so an urgent message sat unseen until someone opened the inbox.
async function notifyStaffOfMessage(tenantId: string, subject: string, name: string, email: string): Promise<void> {
  const staff = await withTenantContext(tenantId, (tx) => tx.user.findMany({ where: { tenantId, roles: { hasSome: ["tenant_owner", "tenant_admin", "order_manager"] } }, select: { email: true } }));
  if (staff.length === 0) return;
  const { sendIndividually } = await import("@/lib/notifications/send-individually");
  const { escapeHtml } = await import("@/lib/resend");
  await sendIndividually(staff.map((s) => s.email), `New store message: ${subject.slice(0, 120)}`, `<p>A new message arrived through your store's contact form.</p><p><strong>${escapeHtml(subject)}</strong><br/>From: ${escapeHtml(name)} (${escapeHtml(email)})</p><p>Open the Support inbox in your dashboard to read and reply.</p>`);
}

async function handler(req: NextRequest) {
  const tenant = await resolveCustomerApiTenant(req);
  if (!tenant) return apiError(400, "store_unavailable", "This store is unavailable right now.");

  const rl = await limit({ prefix: "ratelimit:contact-message", key: `${tenant.tenantId}:${clientIp(req)}`, limit: 5, windowSec: 15 * 60, onError: "memory", logTag: "contact-message" });
  if (!rl.success) return rateLimitedResponse(rl.retryAfterSeconds, "Too many messages. Please try again shortly.") as NextResponse;

  const body: unknown = await req.json().catch(() => null);
  // F-2778: honeypot. The storefront form never renders a "website" field, so any value there is a bot: answer as if saved, store nothing.
  if (body && typeof body === "object" && typeof (body as { website?: unknown }).website === "string" && (body as { website: string }).website.trim() !== "") {
    return NextResponse.json({ success: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
  }
  const parsed = contactMessageSchema.safeParse(body);
  if (!parsed.success) return apiError(400, "validation_error", "Please fill in your name, a valid email and a message.");
  // F-2778: a per-sender limit as well as the per-IP one, so rotating addresses cannot flood one inbox from one e-mail.
  const perEmail = await limit({ prefix: "ratelimit:contact-email", key: `${tenant.tenantId}:${parsed.data.email.trim().toLowerCase()}`, limit: 3, windowSec: 60 * 60, onError: "memory", logTag: "contact-email" });
  if (!perEmail.success) return rateLimitedResponse(perEmail.retryAfterSeconds, "Too many messages from this address. Please try again later.") as NextResponse;

  const customer = await getStorefrontCustomer(tenant.tenantId).catch(() => null);
  await withTenantContext(tenant.tenantId, (tx) =>
    tx.customerMessage.create({ data: { tenantId: tenant.tenantId, customerId: customer?.id ?? null, ...parsed.data }, select: { id: true } })
  );
  // F-1057: a product-incident report e-mails the owner, admins and order managers straight away (best effort; the message is already saved).
  if (isIncidentSubject(parsed.data.subject)) {
    void notifyIncident(tenant.tenantId, parsed.data.subject, parsed.data.name, parsed.data.email).catch((err) => console.error("[incident] staff notice failed:", err instanceof Error ? err.message : err));
  } else {
    void notifyStaffOfMessage(tenant.tenantId, parsed.data.subject, parsed.data.name, parsed.data.email).catch((err) => console.error("[contact] staff notice failed:", err instanceof Error ? err.message : err));
  }
  return NextResponse.json({ success: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export const POST = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, handler));
