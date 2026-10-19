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
