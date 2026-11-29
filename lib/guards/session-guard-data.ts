import type { Session } from "next-auth";
import type { SessionGuardData } from "../auth/session-context";

// Server-computed data attached to the session by lib/auth/tenant-auth.ts (from the single live get_session_context read of THIS request:
// Session + User + Tenant). Present on sessions produced by the real auth(); absent on stubbed/test sessions and platform sessions, in which
// case every caller falls back to its own database read, exactly as before.
export function guardDataOf(session: Session): SessionGuardData | null {
  return (session as unknown as { __guard?: SessionGuardData }).__guard ?? null;
}

/** The live Tenant row read with this request's session, but only if it is the tenant being asked about. */
export function guardTenantFor(session: Session, tenantId: string | null | undefined): NonNullable<SessionGuardData["tenant"]> | null {
  const t = guardDataOf(session)?.tenant ?? null;
  return t && tenantId && t.id === tenantId ? t : null;
}
