// DEC-3 (SRS 5.1 addendum): session lifetimes. Idle = the sliding window (Session.expires is pushed to now + idle on activity);
// absolute = hard ceiling stored as Session.absoluteExpiresAt, never extended. Impersonation rows keep their own 30-minute,
// non-renewable TTL and never use this module. The 24 h MFA-freshness rule (require-mfa) is unchanged and independent.
import type { Role } from "@prisma/client";

export interface SessionPolicy {
  idleSeconds: number;
  absoluteSeconds: number;
}

export const PLATFORM_SESSION_POLICY: SessionPolicy = { idleSeconds: 30 * 60, absoluteSeconds: 12 * 60 * 60 };
export const STAFF_SESSION_POLICY: SessionPolicy = { idleSeconds: 2 * 60 * 60, absoluteSeconds: 7 * 24 * 60 * 60 };
export const CUSTOMER_SESSION_POLICY: SessionPolicy = { idleSeconds: 30 * 24 * 60 * 60, absoluteSeconds: 90 * 24 * 60 * 60 };

/** A tenant user holding any role other than `customer` (or none at all is treated as customer-only, like isCustomerOnlyRoles). */
export function tenantSessionPolicyForRoles(roles: readonly Role[]): SessionPolicy {
  return roles.every((r) => r === "customer") ? CUSTOMER_SESSION_POLICY : STAFF_SESSION_POLICY;
}

export function initialSessionTimes(policy: SessionPolicy, now: Date = new Date()): { expires: Date; absoluteExpiresAt: Date } {
  const absoluteExpiresAt = new Date(now.getTime() + policy.absoluteSeconds * 1000);
  return { expires: new Date(Math.min(now.getTime() + policy.idleSeconds * 1000, absoluteExpiresAt.getTime())), absoluteExpiresAt };
}

/** Next sliding expiry: now + idle, never beyond the absolute ceiling (null = legacy row without one). */
export function slidExpiry(policy: SessionPolicy, absoluteExpiresAt: Date | null, now: Date = new Date()): Date {
  const idle = now.getTime() + policy.idleSeconds * 1000;
  return new Date(absoluteExpiresAt ? Math.min(idle, absoluteExpiresAt.getTime()) : idle);
}

const MIN_WRITE_DELTA_MS = 60_000; // do not rewrite the row for sub-minute extensions

/**
 * Decision for Auth.js's sliding-refresh callback. `row` is the stored Session; idleTimeoutSeconds NULL (legacy row) falls back to
 * `fallbackIdleSeconds`. Returns the new expiry to persist, or null when nothing should be written.
 * The absolute ceiling is applied to every extension, so a session can never outlive absoluteExpiresAt.
 */
export function nextSlidingExpiry(
  row: { expires: Date; absoluteExpiresAt: Date | null; idleTimeoutSeconds: number | null },
  fallbackIdleSeconds: number,
  now: Date = new Date()
): Date | null {
  const idle = row.idleTimeoutSeconds ?? fallbackIdleSeconds;
  const next = slidExpiry({ idleSeconds: idle, absoluteSeconds: 0 }, row.absoluteExpiresAt, now);
  return next.getTime() - row.expires.getTime() >= MIN_WRITE_DELTA_MS ? next : null;
}
