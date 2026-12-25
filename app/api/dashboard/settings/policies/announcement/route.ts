import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { withCsrfCheck } from "@/lib/csrf";
import { tenantSubdomainFromRequest } from "@/lib/orders/route-guard";
import { cmsApiError, guardCmsRoute } from "@/lib/cms/route-guard";
import { StaleEditError, STALE_EDIT_MESSAGE, assertFresh } from "@/lib/cms/concurrency";
import { normalizeTimeZone } from "@/lib/tz";
import { withTenantContext } from "@/lib/auth-db";
import { prisma } from "@/lib/prisma";
import { limit } from "@/lib/rate-limit/limit";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { storefrontChromeCacheTag } from "@/lib/storefront/chrome-data";
import { readStorePoliciesFresh, storePoliciesCacheTag } from "@/lib/store-policies/server";
import { announcementOf, announcementVersion, parseAnnouncementInput } from "@/lib/store-policies/announcement";
import { isAnnouncementVariant } from "@/lib/store-policies/shared";
import { withErrorHandling } from "@/lib/with-error-handling";

const ROLES = ["tenant_owner", "tenant_admin"] as const;

// 17.11 / 17.17 s5: PATCH {text, link, endsAt, variant?: info|offer|warning|null, expectedVersion} -> {version}. tenant_owner / tenant_admin ONLY (content_manager 403).
// Writes ONLY the four announcement columns (text, link, end, variant) (never the legal fields); the closed-store notice is not editable here.
async function GETImpl(req: NextRequest) {
  const guard = await guardCmsRoute(req, [...ROLES]);
  if (!guard.ok) return guard.response;
  const [p, t] = await Promise.all([readStorePoliciesFresh(guard.tenantId), prisma.tenant.findUnique({ where: { id: guard.tenantId }, select: { timezone: true } })]);
  return NextResponse.json({ ...announcementOf(p), timezone: normalizeTimeZone(t?.timezone), version: announcementVersion(p) }, { headers: { "Cache-Control": "no-store" } });
}

async function patch(req: NextRequest) {
  const guard = await guardCmsRoute(req, [...ROLES]);
  if (!guard.ok) return guard.response;
  const rl = await limit({ prefix: "ratelimit:m17-announcement", key: `${guard.tenantId}:${guard.userId}`, limit: 30, windowSec: 60, onError: "memory", logTag: "m17-announcement" });
  if (!rl.success) {
    const res = cmsApiError(429, "rate_limited", "Too many changes. Wait a moment and try again.");
    res.headers.set("Retry-After", String(Math.max(1, Math.ceil(rl.retryAfterSeconds))));
    return res;
  }
  const body = await req.json().catch(() => null);
  const tz = await prisma.tenant.findUnique({ where: { id: guard.tenantId }, select: { timezone: true } });
  const parsed = parseAnnouncementInput(body, normalizeTimeZone(tz?.timezone));
  if (!parsed.ok) return cmsApiError(400, "validation_error", parsed.message, { field: parsed.field });
  const { value } = parsed;
  try {
    await withTenantContext(guard.tenantId, async (tx) => {
      const row = await tx.tenant.findUnique({ where: { id: guard.tenantId }, select: { announcementText: true, announcementLink: true, announcementEndsAt: true, announcementVariant: true } });
      const current = { announcementText: row?.announcementText ?? null, announcementLink: row?.announcementLink ?? null, announcementEndsAt: row?.announcementEndsAt ? row.announcementEndsAt.toISOString() : null, announcementVariant: isAnnouncementVariant(row?.announcementVariant) ? row.announcementVariant : null };
      assertFresh(parsed.expectedVersion, announcementVersion(current));
      await tx.tenant.update({ where: { id: guard.tenantId }, data: { announcementText: value.text, announcementLink: value.link, announcementEndsAt: value.endsAt ? new Date(value.endsAt) : null, announcementVariant: value.text ? value.variant : null } });
      await tx.auditLog.create({
        data: {
          actorUserId: guard.actor.id,
          actorNameSnapshot: guard.actor.nameSnapshot,
          tenantId: guard.tenantId,
          action: AUDIT_ACTIONS.STORE_ANNOUNCEMENT_UPDATED,
          targetType: "Tenant",
          targetId: guard.tenantId,
          metadata: { hasAnnouncement: !!value.text, hadAnnouncement: !!current.announcementText, hasLink: !!value.link, hasEndDate: !!value.endsAt },
        },
      });
    });
  } catch (err) {
    if (err instanceof StaleEditError) return cmsApiError(409, "stale_edit", STALE_EDIT_MESSAGE);
    throw err;
  }
  revalidateTag(storefrontChromeCacheTag(guard.tenantId), { expire: 0 });
  revalidateTag(storePoliciesCacheTag(guard.tenantId), { expire: 0 });
  return NextResponse.json({ version: announcementVersion(await readStorePoliciesFresh(guard.tenantId)) });
}

export const PATCH = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, patch));
export const GET = withErrorHandling(GETImpl);
