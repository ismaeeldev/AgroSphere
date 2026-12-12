import type { Session } from "next-auth";
import { getTenantGuardRow } from "./tenant-row";
import { guardTenantFor } from "./session-guard-data";
import { GuardError } from "./types";

// Module 5.5 (SRS 2.2.3) — blocks a suspended tenant's OWN users from the Dashboard/Storefront,
// with 3 explicit exceptions:
//   1. /dashboard/login — so a suspended tenant can see WHY and sign in to check.
//   2. /dashboard/billing — so a billing-suspended tenant can pay to recover.
//   3. An exact-match order-fulfillment status-transition route, for exactly the
//      processing→shipped / shipped→delivered transitions on an order already in flight — NOT a
//      wildcard on anything containing "order" (that would also let refunds/cancellations/
//      quantity-edits slip through, which is NOT the narrow exception SRS 2.2.3 describes).
//      Orders don't exist yet this early in the build (Module 6+) — ORDER_FULFILLMENT_ROUTES
//      starts empty and Module 6's Master Prompt MUST register its real status-transition route
//      here by exact path, with its own body-level transition-target check limited to those two
//      transitions specifically — see PROJECT-STATE.md's standing-rule entry for this guard.
//
// CRITICAL — must bypass entirely for an active impersonation session, for EVERY method including
// GET: per SRS 2.2.2a edge case (b), an admin's already-authorized read-only impersonation access
// must keep working against a tenant that becomes suspended mid-session — these access-block
// guards exist to stop the TENANT'S OWN users, never a platform admin's independently-authorized
// read-only view. Do NOT rely on rejectIfImpersonating's own mutation-only rejection to cover
// this implicitly — a GET under impersonation must sail through THIS guard untouched. This guard
// is inserted in the pipeline AFTER rejectIfImpersonating's own mutation-check (lib/guards/
// index.ts), so a MUTATING impersonation request is already rejected by that check — with the
// correct read_only_impersonation error — before it would ever reach this guard's own bypass.
// PAY-12: the pay-to-recover routes declare their OWN paths (the Subscribe and Manage-billing buttons), so they must be listed by exact path too; before
// this a billing-suspended owner got 403 tenant_suspended on the very buttons meant to recover the store. Plan change, Connect onboarding and every
// other money route stay blocked.
const ALLOWED_PATHS = new Set(["/dashboard/login", "/dashboard/billing", "/dashboard/billing/subscribe", "/dashboard/billing/portal"]);

// Module 6.5 registered its order status-transition route here. The transition route
// (app/api/dashboard/orders/[id]/transition/route.ts) declares THIS path to the guard ONLY when
// the request body's target is `shipped` or `delivered` — every other target (cancel, refund,
// processing, ...) declares "/dashboard/orders/transition", which stays blocked for a suspended
// tenant. The FROM side (processing -> shipped, shipped -> delivered only) is enforced by the
// order transition table itself (lib/orders/transitions.ts), so this exception is exactly the
// two in-flight fulfillment transitions SRS 2.2.3 describes, never a wildcard.
export const ORDER_FULFILLMENT_TRANSITION_PATH = "/dashboard/orders/fulfillment-transition";
export const ORDER_FULFILLMENT_ROUTES: ReadonlySet<string> = new Set([ORDER_FULFILLMENT_TRANSITION_PATH]);

export async function rejectIfTenantSuspended(session: Session, path: string | undefined): Promise<void> {
  if (session.user.isImpersonation) return;
  if (!session.user.tenantId) return;

  // Live row already read in this request's single session query when available (never cached across requests).
  const tenant = guardTenantFor(session, session.user.tenantId) ?? (await getTenantGuardRow(session.user.tenantId));
  if (!tenant || tenant.status !== "suspended") return;

  if (path && (ALLOWED_PATHS.has(path) || ORDER_FULFILLMENT_ROUTES.has(path))) return;

  throw new GuardError("tenant_suspended", "This tenant's account is currently suspended.");
}
