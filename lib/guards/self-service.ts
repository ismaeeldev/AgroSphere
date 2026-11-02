import { NextResponse, type NextRequest } from "next/server";
import type { Session } from "next-auth";
import { guardDashboardRoute } from "./index";
import { guardErrorToResponse } from "./guard-error-response";
import { STAFF_ROLES } from "../staff-roles";

type SelfServiceSession = Session & { user: Session["user"] & { id: string } };

// Module 6.1 final-audit fix — the guard for /api/dashboard/account/* and /api/dashboard/mfa/*
// (self-service routes every staff role may call). These routes originally used a bare `auth()`
// session read, which skipped the entire guard pipeline: no sessionVersion revocation check (a
// session revoked by a password change / role change / removal could still write), no tenant
// match against the subdomain, no read-only-impersonation rejection, no suspended/deleted-tenant
// rejection. This runs the SAME composed pipeline as every other Dashboard mutation, with all six
// staff roles allowed (any staff member manages their own profile/MFA) and no mfaContext.
export async function guardSelfServiceRoute(
  req: NextRequest,
  path: string
): Promise<{ ok: true; session: SelfServiceSession; tenantId: string } | { ok: false; response: NextResponse }> {
  const resolvedTenantId = req.headers.get("x-tenant-id");
  if (!resolvedTenantId) {
    // No tenant subdomain resolved (root/platform host) — requireTenantMatchStep would silently
    // no-op on an empty id, so refuse explicitly instead.
    return {
      ok: false,
      response: NextResponse.json({ error: "unauthenticated", message: "Not signed in.", retryable: false }, { status: 401 }),
    };
  }
  try {
    const ctx = await guardDashboardRoute(
      [...STAFF_ROLES],
      resolvedTenantId,
      undefined,
      undefined,
      req.method,
      path
    );
    // requireSessionStep guarantees a session with a user id once the pipeline passes.
    return { ok: true, session: ctx.session as SelfServiceSession, tenantId: ctx.resolvedTenantId! };
  } catch (err) {
    const response = guardErrorToResponse(err);
    if (response) return { ok: false, response };
    throw err;
  }
}
