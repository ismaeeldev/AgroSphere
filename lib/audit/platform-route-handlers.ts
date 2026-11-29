import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { getPlatformAuditEntry, getPlatformAuditLog, PLATFORM_FILTERABLE_ACTIONS } from "./platform-audit-log";
import { auditPlatformRead } from "@/lib/order-volume";
import { listImpersonationSessions, searchActors, searchTenants } from "./platform-audit-lookups";
import { parsePlatformAuditQuery, PLATFORM_ID_RE } from "./platform-shared";

// Module 13.5 - GET-ONLY handlers for /api/super-admin/audit*. EXPLICIT owner-only gate (platform_staff is rejected: the audit trail is the
// oversight mechanism for staff's own actions). The guard is injectable ONLY so tests can stub the session step.
type Guard = (roles: Role[]) => Promise<{ session?: { user?: { id?: string; name?: string | null; email?: string | null } } | null }>;
export interface AuditHandlerDeps { guard?: Guard }

export const AUDIT_ALLOWED_ROLES: Role[] = ["platform_owner"];
const err = (status: number, error: string, message: string, retryable = false) => NextResponse.json({ error, message, retryable }, { status, headers: { "Cache-Control": "no-store" } });

// F-622: the signed-in admin who is looking, so every cross-tenant audit read can be attributed to them.
type Viewer = { id: string; name: string };

async function gate(d: AuditHandlerDeps, viewerOut?: { v?: Viewer }): Promise<NextResponse | null> {
  const guard = d.guard ?? (guardSuperAdminRoute as Guard);
  try {
    const ctx = await guard(AUDIT_ALLOWED_ROLES);
    if (!ctx.session?.user?.id) return err(401, "unauthenticated", "Sign in required.");
    if (viewerOut) viewerOut.v = { id: ctx.session.user.id, name: ctx.session.user.name ?? ctx.session.user.email ?? "platform-admin" };
    return null;
  } catch (e) {
    const res = guardErrorToResponse(e);
    if (res) return res as NextResponse;
    throw e;
  }
}
const ok = (body: unknown) => NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
const unavailable = () => err(503, "unavailable", "Could not load the audit log. Try again.", true);

/** F-622: one attributed row per audit view (deduped for 60 s per admin by auditPlatformRead); a failure to log never blocks the read. */
async function recordAuditView(viewer: Viewer | undefined, fn: string, metadata: Record<string, unknown>): Promise<void> {
  if (!viewer) return;
  try { await auditPlatformRead(fn, metadata, viewer); } catch (e) { console.error("[audit-view] could not record the read:", e instanceof Error ? e.name : e); }
}

export function makeAuditHandlers(d: AuditHandlerDeps = {}) {
  return {
    list: async (req: Request) => {
      const who: { v?: Viewer } = {};
      const denied = await gate(d, who); if (denied) return denied;
      const sp = new URL(req.url).searchParams;
      const parsed = parsePlatformAuditQuery(sp);
      if (!parsed.ok) return err(400, "invalid_input", parsed.message);
      try {
        if (sp.get("view") === "impersonation") {
          const f = parsed.filters;
          return ok(await listImpersonationSessions({ actorId: f.actorId, tenantId: f.tenantId, dateFrom: f.dateFrom, dateTo: f.dateTo }, { cursor: parsed.cursor, limit: parsed.limit }));
        }
        const page = await getPlatformAuditLog(parsed.filters, { cursor: parsed.cursor, limit: parsed.limit });
        await recordAuditView(who.v, "audit.list", { filters: Object.keys(parsed.filters).filter((k) => (parsed.filters as Record<string, unknown>)[k] !== undefined) });
        return ok(page);
      } catch { return unavailable(); }
    },
    entry: async (_req: Request, id: string) => {
      const who: { v?: Viewer } = {};
      const denied = await gate(d, who); if (denied) return denied;
      if (!PLATFORM_ID_RE.test(id)) return err(400, "invalid_input", "Invalid entry id.");
      try {
        const e = await getPlatformAuditEntry(id);
        if (e) await recordAuditView(who.v, "audit.entry", { entryId: id });
        return e ? ok({ entry: e }) : err(404, "not_found", "Audit entry not found.");
      } catch { return unavailable(); }
    },
    options: async (req: Request) => {
      const denied = await gate(d); if (denied) return denied;
      const sp = new URL(req.url).searchParams;
      const q = (sp.get("q") ?? "").trim();
      if (q.length > 100 || Array.from(q).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return err(400, "invalid_input", "Invalid search.");
      const kind = sp.get("kind");
      try {
        if (kind === "tenants") return ok({ tenants: await searchTenants(q) });
        if (kind === "actors") return ok({ actors: await searchActors(q) });
        return ok({ actions: PLATFORM_FILTERABLE_ACTIONS });
      } catch { return unavailable(); }
    },
  };
}
