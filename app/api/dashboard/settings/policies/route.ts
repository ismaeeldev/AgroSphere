import { syncBillingIdentityToStripe } from "@/lib/billing/billing-identity";
import { StaleEditError, STALE_EDIT_MESSAGE, assertFresh, hashVersion } from "@/lib/cms/concurrency";
import { normalizeTimeZone } from "@/lib/tz";
import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { guardCustomersRoute, customerApiError } from "@/lib/customers/route-guard";
import { SUPPORT_SETTINGS_PATH } from "@/lib/customers/shared";
import { parsePolicyInput } from "@/lib/store-policies/shared";
import { readStorePoliciesFresh, storePoliciesCacheTag } from "@/lib/store-policies/server";
import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { storefrontChromeCacheTag } from "@/lib/storefront/chrome-data";
import { withErrorHandling } from "@/lib/with-error-handling";
import { fieldChanges } from "@/lib/audit/field-changes";

// GET/PUT - SF2 (requirement added by decision): the tenant's shipping and policy settings (delivery lead time, minimum order,
// shipping + returns policy text, return window, tax ID printed on invoices). Same guard as the support contact settings:
// tenant_owner / tenant_admin. Validation is server-authoritative.
async function GETImpl(req: NextRequest) {
  const guard = await guardCustomersRoute(req, SUPPORT_SETTINGS_PATH);
  if (!guard.ok) return guard.response;
  const [policies, tenant] = await Promise.all([readStorePoliciesFresh(guard.tenantId), prisma.tenant.findUnique({ where: { id: guard.tenantId }, select: { timezone: true } })]);
  // `timezone`: the store's zone (the "Ends on" date is read and written in it). `version`: hash of the saved values (optimistic concurrency).
  return NextResponse.json({ ...policies, timezone: normalizeTimeZone(tenant?.timezone), version: hashVersion(policies) }, { headers: { "Cache-Control": "no-store" } });
}

async function putHandler(req: NextRequest) {
  const guard = await guardCustomersRoute(req, SUPPORT_SETTINGS_PATH);
  if (!guard.ok) return guard.response;
  const rawBody = await req.json().catch(() => null);
  let body = rawBody;
  let expectedVersion: unknown;
  if (rawBody && typeof rawBody === "object" && !Array.isArray(rawBody)) {
    const { expectedVersion: ev, ...rest } = rawBody as Record<string, unknown>; // not a policy field
    expectedVersion = ev;
    body = rest;
  }
  const tzRow = await prisma.tenant.findUnique({ where: { id: guard.tenantId }, select: { timezone: true } });
  const parsed = parsePolicyInput(body, normalizeTimeZone(tzRow?.timezone));
  if (!parsed.ok) return customerApiError(400, "validation_error", parsed.message, { field: parsed.field });
  try {
    assertFresh(expectedVersion, hashVersion(await readStorePoliciesFresh(guard.tenantId)));
  } catch (err) {
    if (err instanceof StaleEditError) return customerApiError(409, "stale_edit", STALE_EDIT_MESSAGE);
    throw err;
  }
  // F-1668: Stripe fixes a connected account's country at creation, so the store country cannot change once a Connect account exists.
  const current = await prisma.tenant.findUnique({ where: { id: guard.tenantId }, select: { country: true, stripeConnectAccountId: true } });
  if (current?.stripeConnectAccountId && (current.country ?? null) !== (parsed.data.country ?? null)) {
    return customerApiError(409, "country_locked", "The store country cannot be changed after Stripe has been connected. Contact support if it is wrong.", { field: "country" });
  }
  // M4: a legacy client that does not send announcementVariant must not reset it (the key is kept as stored); text cleared => variant cleared by the parser.
  const variantSent = !!body && typeof body === "object" && "announcementVariant" in (body as object);
  const { announcementVariant: parsedVariant, ...parsedRest } = parsed.data;
  const data = { ...parsedRest, ...(variantSent || !parsed.data.announcementText ? { announcementVariant: parsedVariant } : {}), dealerLicenceExpiry: parsed.data.dealerLicenceExpiry ? new Date(parsed.data.dealerLicenceExpiry + "T00:00:00Z") : null, announcementEndsAt: parsed.data.announcementEndsAt ? new Date(parsed.data.announcementEndsAt) : null };
  // F-3601: the setting and its audit row commit in ONE transaction (a failed audit write can no longer leave an unlogged change).
  // F-3600: the audit row records before/after values of the money and legal fields (the tax ID is masked in the UI only).
  await withTenantContext(guard.tenantId, async (tx) => {
    const before = await tx.tenant.findUnique({
      where: { id: guard.tenantId },
      select: { taxId: true, legalName: true, legalAddress: true, country: true, returnWindowDays: true, minimumOrderAmount: true, dealerLicenceNo: true, dealerLicenceExpiry: true },
    });
    await tx.tenant.update({ where: { id: guard.tenantId }, data });
    const tracked = ["taxId", "legalName", "legalAddress", "country", "returnWindowDays", "minimumOrderAmount", "dealerLicenceNo", "dealerLicenceExpiry"] as const;
    const after: Record<string, unknown> = {};
    for (const k of tracked) if (k in data) after[k] = (data as Record<string, unknown>)[k];
    const changes = fieldChanges((before ?? {}) as Record<string, unknown>, after);
    await tx.auditLog.create({
      data: {
        actorUserId: guard.actor.id,
        actorNameSnapshot: guard.actor.nameSnapshot,
        tenantId: guard.tenantId,
        action: AUDIT_ACTIONS.STORE_POLICIES_UPDATED,
        targetType: "Tenant",
        targetId: guard.tenantId,
        metadata: {
          changes,
          hasMinimumOrder: parsed.data.minimumOrderAmount !== null,
          returnWindowDays: parsed.data.returnWindowDays,
          customerCancelAfterPayment: parsed.data.customerCancelAfterPayment,
          holdNewReviews: parsed.data.holdNewReviews,
          hasShippingPolicy: !!parsed.data.shippingPolicy,
          hasReturnsPolicy: !!parsed.data.returnsPolicy,
          hasTaxId: !!parsed.data.taxId,
          hasLegalName: !!parsed.data.legalName,
          hasLegalAddress: !!parsed.data.legalAddress,
          hasDealerLicence: !!parsed.data.dealerLicenceNo,
          hasAnnouncement: !!parsed.data.announcementText,
          storeClosed: !!parsed.data.storeClosedMessage,
        },
      },
    });
  });
  // F-1641: keep the platform's subscription invoice in line with the tenant's legal entity (best effort, never blocks the save).
  void syncBillingIdentityToStripe(guard.tenantId).catch((err) => console.error("[billing-identity] stripe customer sync failed:", (err as Error)?.message));
  revalidateTag(storefrontChromeCacheTag(guard.tenantId), { expire: 0 });
  revalidateTag(storePoliciesCacheTag(guard.tenantId), { expire: 0 });
  return NextResponse.json({ ...parsed.data, version: hashVersion(await readStorePoliciesFresh(guard.tenantId)) });
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, putHandler));

export const GET = withErrorHandling(GETImpl);
