import NextAuth from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { cookies } from "next/headers";
import { prisma } from "../prisma";
import { withTenantContext, withPlatformContext, resolveUserTenantId } from "../auth-db";

// NextAuth config for the tenant-scoped system (storefront + dashboard) — all tenant-scoped
// roles and customers. A genuinely SEPARATE config from platform-auth.ts, per SRS 5.1.4's
// distinct-cookie-namespace requirement — not a shared config with a role check bolted on.
//
// NO Credentials provider is registered here — Auth.js's Credentials provider is architecturally
// incompatible with `session.strategy: "database"`: confirmed directly (@auth/core's own
// assertConfig throws `UnsupportedStrategy`, "Signing in with credentials only supported if JWT
// strategy is enabled," when Credentials is the only registered provider under the database
// strategy) and there is no documented escape hatch — Credentials' `authorize()` only returns a
// plain user object for NextAuth to JWT-encode; it has no adapter access to create a real
// database Session row. Since the SRS's database-session requirement (SRS 5.1.6 — plan/role/
// suspension changes must take effect on the very next request) is non-negotiable, credential
// login is instead implemented as a plain function (credentialsLogin, below) that validates the
// password and creates the database Session row DIRECTLY via the same PrismaAdapter instance
// this NextAuth config uses — see app/api/auth/credentials-login/route.ts, which calls it and
// sets the resulting sessionToken as this exact cookie. `auth()` then reads that row back
// exactly as if NextAuth's own built-in flow had created it (confirmed: NextAuth's database-
// session lookup path treats the cookie value as the raw, undecoded sessionToken and looks it up
// via adapter.getSessionAndUser() — there is no JWT decoding step in the database-strategy path).
export const adapter = PrismaAdapter(prisma);

export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days, NextAuth's own default

export const tenantSessionCookie = {
  name: "agrosphere.tenant-session-token",
  options: {
    httpOnly: true,
    sameSite: "lax" as const,
    // Same pattern as every other cookie in this project (platform-auth.ts, draft-cookie.ts,
    // mfa-pending-cookie.ts): `secure: true` unconditionally breaks the ENTIRE tenant dashboard
    // login flow in local dev, since dev always serves over plain HTTP and Chromium silently
    // refuses to store/send a Secure cookie over HTTP — confirmed directly while testing Module
    // 6.2 (login returned 200 and set the cookie, but every subsequent /dashboard request saw no
    // session and bounced back to /dashboard/login). Still `true` in any real
    // NODE_ENV=production deployment.
    secure: process.env.NODE_ENV === "production",
    // NEVER set a `domain` here — see SRS 5.1.4, this is the exact misconfiguration that causes
    // cross-subdomain cookie leakage. Defaults to host-only scoping, per SRS 5.1.4's explicit
    // prohibition on a shared `.agrosphere.com` cookie domain. Re-confirmed during Module 3.4's
    // hardening pass — no environment-specific override exists anywhere in this file.
    path: "/",
  },
};

export const { handlers, auth, signOut } = NextAuth({
  trustHost: true, // tenant hosts are <sub>.<root-domain>; without this a production build rejects them (UntrustedHost)
  session: { strategy: "database" },
  adapter,
  cookies: {
    sessionToken: tenantSessionCookie,
  },
  providers: [],
  callbacks: {
    async session({ session }) {
      // `user` (the destructured adapter-joined User row) is UNRELIABLE here and deliberately
      // not used — @auth/prisma-adapter's getSessionAndUser() joins Session -> User with no
      // app.tenant_id/app.is_platform_context set, and User's RLS policy (Module 2.6) blocks
      // that join unconditionally, so the joined `user` is always null regardless of whether the
      // session itself is valid. Confirmed directly during this sub-module's build.
      //
      // session.userId IS reliable — it's a plain column read off the Session row itself, which
      // has no RLS. Use it to first resolve the correct tenant context via the narrow
      // SECURITY DEFINER lookup (resolveUserTenantId), THEN re-read the live User row under that
      // now-known-correct context.
      const userId = (session as unknown as { userId: string }).userId;

      // Module 5.4 — Session has no RLS (plain infra table), so this raw read is always safe,
      // including for an impersonation row whose userId belongs to a PLATFORM admin (an
      // impersonation "token" is itself a Session row with userId = the admin's own User.id, per
      // lib/auth/tenant-auth.ts's model-level comment). isImpersonation/impersonationTenantId
      // drive two branches below that the pre-5.4 version of this callback didn't need: which
      // context to read the live User row under, and which tenantId to expose on session.user.
      const cookieStore = await cookies();
      const sessionToken = cookieStore.get(tenantSessionCookie.name)?.value;
      const sessionRow = sessionToken
        ? await prisma.session.findUnique({
            where: { sessionToken },
            select: { isImpersonation: true, impersonationSessionId: true, impersonationTenantId: true },
          })
        : null;
      const isImpersonation = sessionRow?.isImpersonation ?? false;
      const impersonationTenantId = sessionRow?.impersonationTenantId ?? null;

      // An impersonating admin's OWN User.tenantId is null (platform roles are never
      // tenant-scoped) — resolveUserTenantId would correctly return null for them, which is why
      // this branches BEFORE calling it rather than feeding an impersonation session through the
      // normal tenant-resolution path and getting a false "no tenant" result.
      const tenantId = isImpersonation ? impersonationTenantId : await resolveUserTenantId(userId);

      // The admin's own User row has tenantId: null, so it must be read via withPlatformContext
      // (the same context platform-auth.ts's own session callback uses), never withTenantContext
      // — User's RLS policy only admits (tenantId = app.tenant_id) OR
      // (tenantId IS NULL AND platform context), and an impersonating admin's row satisfies only
      // the second branch.
      const liveUser = isImpersonation
        ? await withPlatformContext((tx) => tx.user.findUnique({ where: { id: userId } }))
        : tenantId
          ? await withTenantContext(tenantId, (tx) => tx.user.findUnique({ where: { id: userId } }))
          : null;
      // session.user is null here (not just the destructured `user` argument) because NextAuth's
      // internal session-shape builder merges the adapter-joined `user` onto session.user, and
      // that join is always null for the reason documented above — so session.user never gets
      // constructed at all. Build it directly rather than mutating a null reference.
      if (liveUser) {
        session.user = {
          ...session.user,
          id: liveUser.id,
          name: liveUser.name,
          email: liveUser.email,
          // Exposed as the EFFECTIVE tenant for this session — impersonationTenantId when
          // impersonating (the admin's own liveUser.tenantId is null and would be wrong here),
          // liveUser.tenantId otherwise. lib/guards/require-tenant-match.ts's mismatch check and
          // every withTenantContext call site that reads session.user.tenantId depend on this
          // being the tenant actually being acted on, not the admin's own (nonexistent) one.
          tenantId: isImpersonation ? impersonationTenantId : liveUser.tenantId,
          roles: liveUser.roles,
          mfaEnabled: liveUser.mfaEnabled,
          sessionVersion: liveUser.sessionVersion,
          emailVerified: liveUser.emailVerified,
          createdAt: liveUser.createdAt,
          isImpersonation,
          impersonationSessionId: sessionRow?.impersonationSessionId ?? null,
          impersonationTenantId,
        };
      }
      return session;
    },
  },
});
