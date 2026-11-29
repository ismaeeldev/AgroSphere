import { cache } from "react";
import NextAuth from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { cookies } from "next/headers";
import { prisma } from "../prisma";
import { withTenantContext, withPlatformContext, resolveUserTenantId } from "../auth-db";
import { loadSessionContext, guardDataFromRow, type SessionContextRow } from "./session-context";
import { hashSessionToken, withHashedSessionTokens } from "./session-token";
import { CUSTOMER_SESSION_POLICY, nextSlidingExpiry } from "./session-policy";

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
// Session.sessionToken holds HMAC-SHA-256(AUTH_SECRET, cookie token), never the cookie value (lib/auth/session-token.ts, SECURITY-REVIEW M-3).
const baseAdapter = withHashedSessionTokens(PrismaAdapter(prisma));

// Auth.js (database strategy) silently re-extends Session.expires to now + maxAge (30 days) on the first request after `updateAge`.
// For a 30-minute, NON-renewable impersonation session (SRS 2.2.2a) that meant the countdown banner read ~30 days and the
// time box did not exist. Leave impersonation rows untouched; every ordinary session keeps the default sliding behaviour.
const PLATFORM_ROLES = ["platform_owner", "platform_staff"];

export const adapter: typeof baseAdapter = {
  ...baseAdapter,
  // ONE round trip (get_session_context, migration 20261116090000) instead of the adapter join + Session re-read + a 4-round-trip platform-role
  // transaction: the live Session, User and Tenant rows. Reverse of platform-auth.ts's guard: a platform-role user's session is valid here
  // ONLY when it is a flagged impersonation row, so a platform session token replayed as the tenant cookie is rejected. The row is handed to
  // the session callback below (and on to requireSession) as __ctx, so nothing is read twice. Nothing is cached across requests.
  async getSessionAndUser(sessionToken) {
    const ctx = await loadSessionContext(sessionToken);
    if (!ctx) return null;
    if (!ctx.is_impersonation && ctx.user_roles.some((r) => PLATFORM_ROLES.includes(r))) return null;
    return {
      session: { id: ctx.session_id, sessionToken, userId: ctx.user_id, expires: ctx.expires, sessionVersionAtCreation: ctx.session_version_at_creation, isImpersonation: ctx.is_impersonation, impersonationSessionId: ctx.impersonation_session_id, impersonationTenantId: ctx.impersonation_tenant_id, mfaVerifiedAt: ctx.mfa_verified_at, __ctx: ctx } as never,
      user: null as never, // as before: the session callback builds session.user itself
    };
  },
  // Sliding-expiry refresh: ONE conditional UPDATE (impersonation rows are left untouched) instead of a read followed by a write.
  async updateSession(data) {
    // DEC-3: the new expiry is now + THIS session's idle window (staff 2 h, customer 30 d), capped at its absolute ceiling; Auth.js's own
    // now + maxAge (30 d) value in data.expires is ignored. Throttled: sub-minute extensions write nothing.
    const hashed = hashSessionToken(data.sessionToken);
    const row = await prisma.session.findUnique({ where: { sessionToken: hashed }, select: { expires: true, absoluteExpiresAt: true, idleTimeoutSeconds: true, isImpersonation: true } });
    // Auth.js ignores the returned row; null for an impersonation (untouched) row, as before.
    if (!row || row.isImpersonation) return null;
    const next = nextSlidingExpiry(row, CUSTOMER_SESSION_POLICY.idleSeconds);
    if (!next) return { sessionToken: data.sessionToken, expires: row.expires } as never;
    const r = await prisma.session.updateMany({ where: { sessionToken: hashed, isImpersonation: false }, data: { expires: next, lastSeenAt: new Date() } });
    return r.count > 0 ? ({ sessionToken: data.sessionToken, expires: next } as never) : null;
  },
};

// DEC-3: Auth.js maxAge = the longest idle window (customers, 30 d); staff rows carry their own 2 h idleTimeoutSeconds, applied in updateSession above.
export const SESSION_MAX_AGE_SECONDS = CUSTOMER_SESSION_POLICY.idleSeconds;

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
  session: { strategy: "database", maxAge: SESSION_MAX_AGE_SECONDS, updateAge: 3600 },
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
      // Never serialise the cookie token into /api/auth/session (it would hand the httpOnly secret to page JavaScript).
      delete (session as unknown as { sessionToken?: string }).sessionToken;
      const ctx = (session as unknown as { __ctx?: SessionContextRow }).__ctx;
      if (ctx) {
        // Fast path: everything came from the single live read in getSessionAndUser (same semantics as the fallback below).
        delete (session as unknown as { __ctx?: unknown }).__ctx;
        const imp = ctx.is_impersonation;
        const effTenant = imp ? ctx.impersonation_tenant_id : ctx.user_tenant_id;
        if (imp || effTenant) {
          session.user = {
            ...session.user,
            id: ctx.user_id,
            name: ctx.user_name,
            email: ctx.user_email,
            tenantId: effTenant,
            roles: (imp ? ["tenant_owner"] : ctx.user_roles) as never,
            mfaEnabled: ctx.user_mfa_enabled,
            sessionVersion: ctx.user_session_version,
            emailVerified: ctx.user_email_verified,
            createdAt: ctx.user_created_at,
            isImpersonation: imp,
            impersonationSessionId: ctx.impersonation_session_id,
            impersonationTenantId: ctx.impersonation_tenant_id,
          } as never;
        }
        (session as unknown as { __guard?: unknown }).__guard = guardDataFromRow(ctx);
        return session;
      }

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
            where: { sessionToken: hashSessionToken(sessionToken) },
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
          // While impersonating, the admin's own roles are platform roles, which no Dashboard page, nav item or per-page
          // requireRole accepts (every page except the shell 403'd, and the sidebar was empty). Present the session as a
          // READ-ONLY owner view: rejectIfImpersonating still blocks every mutation, and the real identity stays in the audit trail.
          roles: isImpersonation ? ["tenant_owner"] : liveUser.roles,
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

// Per-request memo of auth() for Server Components: the dashboard shell, sidebar, topbar, page and guards each asked for the session
// (about 7 database round trips each), which stacked to ~20s of first-byte time on a remote database. React.cache dedupes within one
// render; outside a render (route handlers, server actions) it simply calls through, so behaviour there is unchanged.
export const cachedAuth = cache(async () => auth());
