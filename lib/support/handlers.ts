import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { guardDashboardRoute, guardSuperAdminRoute } from "@/lib/guards";
import { guardErrorToResponse } from "@/lib/guards/guard-error-response";
import { parseReply, parseTicketInput, TENANT_TICKET_ROLES, TENANT_TICKET_SUBMIT_ROLES } from "./shared";
import * as tenant from "./tenant-service";
import * as staff from "./staff-service";
import { listAssignableStaff } from "./authors";
import { parseListParams } from "@/lib/dashboard-list-params";
import type { MailFn } from "./notify";

// Module 13.4 - request handlers with injectable guard/mail so tests can stub ONLY the session steps. Tenant handlers pass the
// real req.method + path to guardDashboardRoute (rejectIfImpersonating / rejectIfTenantSuspended / deleted run in the pipeline).
export const SUPPORT_PATH = "/dashboard/support";
const noStore = { "Cache-Control": "no-store" };
const err = (status: number, error: string, message: string, extra: Record<string, unknown> = {}) =>
  NextResponse.json({ error, message, retryable: status >= 500, ...extra }, { status });

type Sess = { user?: { id?: string; name?: string | null; email?: string | null } } | null | undefined;
export type TenantGuard = (roles: Role[], tenantId: string, method: string) => Promise<{ session?: Sess; resolvedTenantId?: string }>;
export type StaffGuard = (roles: Role[]) => Promise<{ session?: Sess }>;
export interface Deps {
  tenantGuard?: TenantGuard;
  staffGuard?: StaffGuard;
  mail?: MailFn;
}
const realTenantGuard: TenantGuard = (roles, tid, method) => guardDashboardRoute(roles, tid, undefined, undefined, method, SUPPORT_PATH);
const realStaffGuard: StaffGuard = (roles) => guardSuperAdminRoute(roles);
const STAFF_ROLES: Role[] = ["platform_owner", "platform_staff"];

async function tctx(req: Request, d: Deps, roles: readonly string[] = TENANT_TICKET_ROLES): Promise<{ tenantId: string; actor: tenant.Actor } | NextResponse> {
  try {
    const hdr = req.headers.get("x-tenant-id") ?? "";
    const g = await (d.tenantGuard ?? realTenantGuard)([...roles] as Role[], hdr, req.method);
    const u = g.session?.user;
    const tenantId = g.resolvedTenantId ?? hdr;
    if (!u?.id || !tenantId) return err(401, "unauthenticated", "Sign in required.");
    return { tenantId, actor: { id: u.id, name: u.name ?? u.email ?? "Tenant user", email: u.email ?? null } };
  } catch (e) {
    const r = guardErrorToResponse(e);
    if (r) return r;
    throw e;
  }
}
async function sctx(d: Deps): Promise<{ actor: staff.StaffActor } | NextResponse> {
  try {
    const g = await (d.staffGuard ?? realStaffGuard)(STAFF_ROLES);
    const u = g.session?.user;
    if (!u?.id) return err(401, "unauthenticated", "Sign in required.");
    return { actor: { id: u.id, name: u.name ?? u.email ?? "platform" } };
  } catch (e) {
    const r = guardErrorToResponse(e);
    if (r) return r;
    throw e;
  }
}
const json = (req: Request) => req.json().catch(() => null);
const cursorOf = (sp: URLSearchParams) => {
  const c = sp.get("cursor");
  if (!c) return null;
  const [createdAt, id] = c.split("|");
  return createdAt && id && id.length <= 64 ? { createdAt, id } : null;
};
const enc = (c: { createdAt: string; id: string } | null) => (c ? `${c.createdAt}|${c.id}` : null);
const limitOf = (sp: URLSearchParams) => Math.min(100, Math.max(1, Number.parseInt(sp.get("limit") ?? "25", 10) || 25));

export function makeTenantHandlers(d: Deps = {}) {
  return {
    list: async (req: Request) => {
      const c = await tctx(req, d);
      if (c instanceof NextResponse) return c;
      const sp = new URL(req.url).searchParams;
      try {
        // URL-driven numbered pages (?page=&pageSize=&q=&status=); without them the legacy cursor response is unchanged.
        if (sp.has("page") || sp.has("pageSize")) {
          const lp = parseListParams(sp, { statuses: tenant.TENANT_TICKET_STATUS_FILTERS });
          const r = await tenant.listTenantTicketsPage(c.tenantId, lp);
          return NextResponse.json({ rows: r.rows, nextCursor: null, page: r.page, pageSize: r.pageSize, total: r.total, pageCount: r.pageCount }, { headers: noStore });
        }
        const r = await tenant.listTenantTickets(c.tenantId, cursorOf(sp), limitOf(sp));
        return NextResponse.json({ rows: r.rows, nextCursor: enc(r.nextCursor) }, { headers: noStore });
      } catch {
        return err(503, "unavailable", "Could not load your tickets.");
      }
    },
    create: async (req: Request) => {
      const c = await tctx(req, d, TENANT_TICKET_SUBMIT_ROLES);
      if (c instanceof NextResponse) return c;
      const p = parseTicketInput(await json(req)); // `priority`/`status`/`assignedTo` in the body are never read
      if (!p.ok) return err(400, "validation_error", p.message);
      const r = await tenant.createTenantTicket(c.tenantId, c.actor, p, { mail: d.mail });
      if (r.kind === "rate_limited") {
        const res = err(429, "rate_limited", "You have raised too many tickets this hour. Please try again later.", { retryable: true, retryAfterSeconds: r.retryAfterSeconds });
        res.headers.set("Retry-After", String(r.retryAfterSeconds));
        return res;
      }
      return NextResponse.json({ ticket: r.ticket }, { status: 201 });
    },
    get: async (req: Request, id: string) => {
      const c = await tctx(req, d);
      if (c instanceof NextResponse) return c;
      const t = await tenant.getTenantTicket(c.tenantId, id);
      return t ? NextResponse.json({ ticket: t }, { headers: noStore }) : err(404, "not_found", "Ticket not found.");
    },
    reply: async (req: Request, id: string) => {
      const c = await tctx(req, d);
      if (c instanceof NextResponse) return c;
      const p = parseReply(await json(req));
      if (!p.ok) return err(400, "validation_error", p.message);
      const r = await tenant.addTenantReply(c.tenantId, c.actor, id, p.body, { mail: d.mail });
      if (r.kind === "not_found") return err(404, "not_found", "Ticket not found.");
      if (r.kind === "closed") return err(409, "ticket_closed", "This ticket is closed. Reopen it to reply.");
      return NextResponse.json({ success: true, reopened: r.reopened }, { status: 201 });
    },
    status: async (req: Request, _id: string) => {
      void _id;
      const c = await tctx(req, d);
      if (c instanceof NextResponse) return c;
      return err(403, "forbidden", "Tenants cannot change a ticket's status. Reply on the ticket to reach support.");
    },
  };
}

export function makeStaffHandlers(d: Deps = {}) {
  return {
    list: async (req: Request) => {
      const c = await sctx(d);
      if (c instanceof NextResponse) return c;
      const sp = new URL(req.url).searchParams;
      try {
        const r = await staff.listStaffTickets(staff.parseStaffFilters(sp), cursorOf(sp), limitOf(sp));
        return NextResponse.json({ rows: r.rows, nextCursor: enc(r.nextCursor) }, { headers: noStore });
      } catch {
        return err(503, "unavailable", "Could not load the ticket queue.");
      }
    },
    get: async (_req: Request, id: string) => {
      const c = await sctx(d);
      if (c instanceof NextResponse) return c;
      const t = await staff.getStaffTicket(id);
      return t ? NextResponse.json({ ticket: t, staff: await listAssignableStaff() }, { headers: noStore }) : err(404, "not_found", "Ticket not found.");
    },
    status: async (req: Request, id: string) => {
      const c = await sctx(d);
      if (c instanceof NextResponse) return c;
      const b = (await json(req)) as { status?: unknown } | null;
      const r = await staff.staffTransition(c.actor, id, b?.status, { mail: d.mail });
      if (r.kind === "not_found") return err(404, "not_found", "Ticket not found.");
      if (r.kind === "invalid_status") return err(400, "validation_error", "Unknown status.");
      if (r.kind === "illegal") return err(409, "illegal_transition", "That status change is not allowed.");
      return NextResponse.json({ success: true, status: r.status });
    },
    assign: async (req: Request, id: string) => {
      const c = await sctx(d);
      if (c instanceof NextResponse) return c;
      const b = (await json(req)) as { assignedTo?: unknown } | null;
      const v = b?.assignedTo;
      if (!(v === null || typeof v === "string")) return err(400, "validation_error", "assignedTo must be a staff id or null.");
      const r = await staff.assignTicket(c.actor, id, v);
      if (r.kind === "not_found") return err(404, "not_found", "Ticket not found.");
      if (r.kind === "not_staff") return err(400, "invalid_assignee", "Tickets can only be assigned to platform staff.");
      if (r.kind === "closed") return err(409, "ticket_closed", "A closed ticket cannot be reassigned.");
      return NextResponse.json({ success: true });
    },
    reply: async (req: Request, id: string) => {
      const c = await sctx(d);
      if (c instanceof NextResponse) return c;
      const p = parseReply(await json(req));
      if (!p.ok) return err(400, "validation_error", p.message);
      const r = await staff.addStaffReply(c.actor, id, p.body, { mail: d.mail });
      if (r.kind === "not_found") return err(404, "not_found", "Ticket not found.");
      if (r.kind === "closed") return err(409, "ticket_closed", "This ticket is closed.");
      return NextResponse.json({ success: true }, { status: 201 });
    },
    note: async (req: Request, id: string) => {
      const c = await sctx(d);
      if (c instanceof NextResponse) return c;
      const p = parseReply(await json(req));
      if (!p.ok) return err(400, "validation_error", p.message);
      const r = await staff.addInternalNote(c.actor, id, p.body);
      if (r.kind === "not_found") return err(404, "not_found", "Ticket not found.");
      return NextResponse.json({ success: true }, { status: 201 });
    },
  };
}
