import type { Session } from "next-auth";
import { GuardError } from "./types";

// Module 5.4's server-side mutation-rejection enforcement for impersonation sessions (SRS
// 2.2.2a). This is the REAL enforcement boundary — the Dashboard's own disabled-button/tooltip
// UI treatment (ImpersonationBanner.tsx and friends) is a UX courtesy layered on top, never a
// substitute for this. Only applies to mutating HTTP methods; GET/HEAD requests (every read) are
// untouched, since impersonation is read-only, not no-access.
const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

export function rejectIfImpersonating(session: Session, method: string): void {
  if (!session.user.isImpersonation) return;
  if (!MUTATING_METHODS.has(method.toUpperCase())) return;
  throw new GuardError("read_only_impersonation", "This session is read-only (impersonation mode).");
}
