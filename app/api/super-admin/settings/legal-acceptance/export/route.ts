import { NextResponse } from "next/server";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { acceptancesCsv, listAcceptances, parseAcceptanceFilters } from "@/lib/platform-settings/legal-acceptance-view";
import { withPlatformContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withErrorHandling } from "@/lib/with-error-handling";

// Owner-only CSV of legal-acceptance evidence (filtered). GET only; cross-site navigations refused; fresh MFA step-up like the audit export.
export const dynamic = "force-dynamic";
const fail = (status: number, error: string, message: string) => NextResponse.json({ error, message, retryable: false }, { status, headers: { "Cache-Control": "no-store" } });

async function GETImpl(req: Request) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return fail(403, "forbidden", "Cross-site requests are not allowed.");
  let userId: string | undefined;
  try {
    const ctx = await guardSuperAdminRoute(["platform_owner"]);
    userId = ctx.session?.user?.id;
    if (!userId) return fail(401, "unauthenticated", "Sign in required.");
  } catch (e) {
    const res = guardErrorToResponse(e);
    if (res) return res as NextResponse;
    throw e;
  }
  const stepUp = enforceStepUp(req, userId);
  if (stepUp) return stepUp;
  const f = parseAcceptanceFilters(new URL(req.url).searchParams);
  const { rows } = await listAcceptances(f, { all: true });
  // SA-A-19: a bulk export of acceptance evidence is itself audited (same as the audit-log export).
  await withPlatformContext((tx) => tx.auditLog.create({ data: { actorUserId: userId!, actorNameSnapshot: "platform-owner", tenantId: null, action: AUDIT_ACTIONS.AUDIT_LOG_EXPORTED, targetType: "LegalAcceptance", targetId: null, metadata: { fn: "legalAcceptanceExport", rowCount: rows.length } } }));
  return new NextResponse(acceptancesCsv(rows), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=\"legal-acceptances.csv\"", "Cache-Control": "no-store" },
  });
}
export const GET = withErrorHandling(GETImpl);
