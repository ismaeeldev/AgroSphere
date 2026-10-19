import type { Role } from "@prisma/client";
import type { Session } from "next-auth";
import { GuardError } from "./types";

// Third dimension of SRS 5.1.2's pipeline. session.user.roles is an array (a staff account may
// hold multiple roles, SRS 0.6) — passes if at least one of the session's roles is allowed.
//
// Throws rather than redirecting/rendering itself, so the SAME function works correctly in both
// page (Server Component — caller renders a 403) and API route contexts (caller returns JSON) —
// the caller decides how to translate the thrown GuardError, since these two contexts need
// different handling.
export async function requireRole(session: Session, allowedRoles: Role[]): Promise<void> {
  const hasAllowedRole = session.user.roles.some((r) => allowedRoles.includes(r));
  if (!hasAllowedRole) {
    throw new GuardError("forbidden", "User does not hold an allowed role for this route");
  }
}
