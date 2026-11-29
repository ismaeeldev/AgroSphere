import type { Session } from "next-auth";
import { getTenantGuardRow } from "./tenant-row";
import { guardTenantFor } from "./session-guard-data";
import { GuardError } from "./types";

// Module 5.5 (SRS 2.2.3) — blocks a soft-deleted tenant's OWN users from the Dashboard/Storefront
// during its 30-day recovery window, identically to rejectIfTenantSuspended (same allowlist:
// /dashboard/login, /dashboard/billing — SRS 2.2.3 names no separate "deleted" access-block
// mechanism, a deleted tenant is just as unreachable as a suspended one for its own users). This
// guard only ever runs in the DASHBOARD_GUARD_PIPELINE (lib/guards/index.ts) — it is never wired
// into SUPER_ADMIN_GUARD_PIPELINE, so the platform_owner's own /super-admin/tenants/[id] view
// (the only place a Restore can be issued from) is structurally unaffected by this guard, not by
// an explicit bypass inside it.
//
// CRITICAL — same impersonation bypass as rejectIfTenantSuspended, for the exact same reason (SRS
// 2.2.2a edge case (b)): an active impersonation session's read-only access must keep working
// against a tenant that gets soft-deleted mid-session. Inserted AFTER rejectIfImpersonating's own
// mutation-check in the pipeline, same ordering rationale as reject-if-tenant-suspended.ts.
const ALLOWED_PATHS = new Set(["/dashboard/login", "/dashboard/billing"]);

export async function rejectIfTenantDeleted(session: Session, path: string | undefined): Promise<void> {
  if (session.user.isImpersonation) return;
  if (!session.user.tenantId) return;

  const tenant = guardTenantFor(session, session.user.tenantId) ?? (await getTenantGuardRow(session.user.tenantId));
  if (!tenant || tenant.deletedAt === null) return;

  if (path && ALLOWED_PATHS.has(path)) return;

  throw new GuardError("tenant_deleted", "This tenant's account is no longer active.");
}
