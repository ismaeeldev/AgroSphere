import { NextResponse } from "next/server";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { enforceStepUp } from "@/lib/guards/step-up";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { withPlatformContext } from "@/lib/auth-db";
import { buildAuditExport } from "@/lib/audit/platform-audit-export";
import { parsePlatformAuditQuery } from "@/lib/audit/platform-shared";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 13.5 - GET /api/super-admin/audit/export: owner-only CSV of the filtered view. GET-only (no mutating verb). A cross-site
// navigation (Sec-Fetch-Site: cross-site) is refused so a third-party page cannot trigger an export (and its audit row).
// The export itself is recorded as ONE AuditLog row (AUDIT_LOG_EXPORTED, fn auditLogExport) with the actor, filters and row count.
export const dynamic = "force-dynamic";

const fail = (status: number, error: string, message: string, retryable = false) =>
  NextResponse.json({ error, message, retryable }, { status, headers: { "Cache-Control": "no-store" } });

async function GETImpl(req: Request) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return fail(403, "forbidden", "Cross-site requests are not allowed.");
  let actor: { id: string | null; name: string };
  try {
    const ctx = await guardSuperAdminRoute(["platform_owner"]);
    const u = ctx.session?.user;
    if (!u?.id) return fail(401, "unauthenticated", "Sign in required.");
    actor = { id: u.id, name: u.name ?? u.email ?? "platform-owner" };
  } catch (e) {
    const res = guardErrorToResponse(e);
    if (res) return res as NextResponse;
    throw e;
  }
  // SA-A-07: a bulk export of every tenant's audit trail is a data-exfiltration primitive: fresh MFA step-up required (the viewer itself is not).
  const stepUp = enforceStepUp(req, actor.id);
  if (stepUp) return stepUp;
  const sp = new URL(req.url).searchParams;
  const parsed = parsePlatformAuditQuery(sp);
  if (!parsed.ok) return fail(400, "invalid_input", parsed.message);
  try {
    const out = await buildAuditExport(parsed.filters);
    await withPlatformContext((tx) =>
      tx.auditLog.create({
        data: {
          actorUserId: actor.id, actorNameSnapshot: actor.name, tenantId: null, action: AUDIT_ACTIONS.AUDIT_LOG_EXPORTED,
          targetType: "PlatformAuditLog", targetId: null,
          metadata: { fn: "auditLogExport", rowCount: out.rowCount, truncated: out.truncated, filters: Object.fromEntries(Array.from(sp.entries()).filter(([k]) => k !== "cursor").slice(0, 20)) },
        },
      })
    );
    const stamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(out.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="platform-audit-${stamp}.csv"`,
        "Cache-Control": "no-store",
        "X-Export-Row-Count": String(out.rowCount),
        "X-Export-Truncated": out.truncated ? "1" : "0",
      },
    });
  } catch {
    return fail(503, "unavailable", "Could not export the audit log. Try again.", true);
  }
}

export const GET = withErrorHandling(GETImpl);
