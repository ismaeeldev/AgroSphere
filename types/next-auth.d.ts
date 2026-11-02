import type { Role } from "@prisma/client";
import type { DefaultSession } from "next-auth";

// The default NextAuth session shape doesn't carry tenantId/roles/mfaEnabled/sessionVersion —
// every later guard (Module 3.3) depends on reading these off the session object, so they're
// added here via module augmentation. tenantId is `string | null` (null for platform accounts).
declare module "next-auth" {
  interface Session {
    user: {
      tenantId: string | null;
      roles: Role[];
      mfaEnabled: boolean;
      sessionVersion: number;
      emailVerified: Date | null;
      // Module 7.5 — tenant-auth sessions only (the legacy storefront profile's "Farmer since").
      createdAt?: Date;
      // Module 5.4 — present (and false/null) on every tenant-auth session, not just
      // impersonation ones, so guard code can branch on them unconditionally without an
      // undefined-check. Absent from platform-auth sessions entirely (impersonation is a
      // tenant-auth-session concept only — see lib/auth/tenant-auth.ts's session callback).
      isImpersonation?: boolean;
      impersonationSessionId?: string | null;
      impersonationTenantId?: string | null;
    } & DefaultSession["user"];
  }

  interface User {
    tenantId?: string | null;
    roles?: Role[];
    mfaEnabled?: boolean;
    sessionVersion?: number;
    emailVerified?: Date | null;
  }
}
