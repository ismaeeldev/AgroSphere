import NextAuth from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "../prisma";
import { withPlatformContext } from "../auth-db";

// NextAuth config for the platform system (admin.agrosphere.com) — platform_owner/platform_staff
// ONLY. A genuinely separate config from tenant-auth.ts: distinct cookie name, distinct adapter
// role-scoping, distinct credential-check logic. Served at a distinct basePath
// (/api/platform-auth), set below, so NextAuth generates correct internal callback/redirect URLs
// under this non-default path — see app/api/platform-auth/[...nextauth]/route.ts.
//
// NO Credentials provider registered here — same reason as tenant-auth.ts: Auth.js's Credentials
// provider is architecturally incompatible with `session.strategy: "database"`. Credential login
// is implemented as a plain function (platformCredentialsLogin, in platform-credentials.ts) that
// creates the database Session row directly via this same adapter instance.
export const adapter = PrismaAdapter(prisma);

export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days, NextAuth's own default

export const platformSessionCookie = {
  name: "agrosphere.platform-session-token",
  options: {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: true,
    // NEVER set a `domain` here — see SRS 5.1.4, this is the exact misconfiguration that causes
    // cross-subdomain cookie leakage. Host-only scoping, same as tenant-auth.ts. Re-confirmed
    // during Module 3.4's hardening pass — no environment-specific override exists anywhere in
    // this file.
    path: "/",
  },
};

export const { handlers, auth, signOut } = NextAuth({
  basePath: "/api/platform-auth",
  session: { strategy: "database" },
  adapter,
  cookies: {
    sessionToken: platformSessionCookie,
  },
  providers: [],
  callbacks: {
    async session({ session }) {
      // `user` (the destructured adapter-joined User row) is UNRELIABLE here for the same reason
      // documented in tenant-auth.ts — the adapter's Session -> User join runs with no
      // app.is_platform_context set, and User's RLS policy blocks it unconditionally. Use
      // session.userId (a plain Session column, no RLS) instead, then re-read the live User row
      // under the correct platform context.
      const userId = (session as unknown as { userId: string }).userId;
      const liveUser = await withPlatformContext((tx) => tx.user.findUnique({ where: { id: userId } }));
      // session.user is null here for the same reason documented in tenant-auth.ts — build it
      // directly rather than mutating a null reference.
      if (liveUser) {
        session.user = {
          ...session.user,
          id: liveUser.id,
          name: liveUser.name,
          email: liveUser.email,
          tenantId: liveUser.tenantId,
          roles: liveUser.roles,
          mfaEnabled: liveUser.mfaEnabled,
          sessionVersion: liveUser.sessionVersion,
          emailVerified: liveUser.emailVerified,
        };
      }
      return session;
    },
  },
});
