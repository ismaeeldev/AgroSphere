import NextAuth from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "../prisma";
import { withHashedSessionTokens } from "./session-token";
import { loadSessionContext, guardDataFromRow, type SessionContextRow } from "./session-context";
import { PLATFORM_SESSION_POLICY, nextSlidingExpiry } from "./session-policy";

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
const baseAdapter = withHashedSessionTokens(PrismaAdapter(prisma)); // stores HMAC(token), see session-token.ts

// Module 5.4 hardening: an impersonation Session row (userId = the admin's own User.id) must be valid ONLY through
// tenant-auth. Without this, replaying its token as the platform cookie yielded a full platform-admin session.
export const adapter: typeof baseAdapter = {
  ...baseAdapter,
  // ONE round trip (get_session_context: Session + LIVE User, never cached) instead of adapter join + impersonation check + session re-read +
  // 4-round-trip user transaction. Impersonation rows stay invalid here; expiry is still enforced by Auth.js from the returned `expires`.
  async getSessionAndUser(sessionToken) {
    const ctx = await loadSessionContext(sessionToken);
    if (!ctx || ctx.is_impersonation) return null;
    return {
      session: { id: ctx.session_id, sessionToken, userId: ctx.user_id, expires: ctx.expires, sessionVersionAtCreation: ctx.session_version_at_creation, isImpersonation: false, mfaVerifiedAt: ctx.mfa_verified_at, __ctx: ctx } as never,
      user: null as never,
    };
  },
};

// DEC-3: platform admin sessions are 30 min idle / 12 h absolute (lib/auth/session-policy.ts); Auth.js maxAge = the idle window.
export const SESSION_MAX_AGE_SECONDS = PLATFORM_SESSION_POLICY.idleSeconds;

export const platformSessionCookie = {
  name: "agrosphere.platform-session-token",
  options: {
    httpOnly: true,
    sameSite: "lax" as const,
    // Real bug found and fixed during Module 5.1's build: this was hardcoded `true`
    // unconditionally — a Secure cookie is REJECTED outright by every browser over plain HTTP,
    // and local dev serves admin.localhost over HTTP, not HTTPS. The browser was silently
    // dropping the Set-Cookie header entirely (confirmed directly: curl, which doesn't enforce
    // the Secure flag, received and could resend the cookie; a real browser never stored it,
    // leaving every post-login request looking unauthenticated — the exact symptom of a
    // redirect-back-to-login loop with zero visible error). Same NODE_ENV-gated pattern already
    // used by lib/draft-cookie.ts's DRAFT_COOKIE_OPTIONS.
    secure: process.env.NODE_ENV === "production",
    // NEVER set a `domain` here — see SRS 5.1.4, this is the exact misconfiguration that causes
    // cross-subdomain cookie leakage. Host-only scoping, same as tenant-auth.ts. Re-confirmed
    // during Module 3.4's hardening pass — no environment-specific override exists anywhere in
    // this file.
    path: "/",
  },
};

export const { handlers, auth, signOut } = NextAuth({
  basePath: "/api/platform-auth",
  // CRITICAL bug found during a post-5.1 security re-audit: without this, auth() silently
  // resolved to session: null for EVERY real, valid, non-expired Session row — not an edge case,
  // the entire platform login flow was broken. Root-caused by directly logging auth()'s return
  // value inside requireSession: getSessionAndUser() (tested in isolation) correctly found the
  // session row by token, but NextAuth's own auth() wrapper still returned null outright.
  // tenant-auth.ts (no custom basePath, default /api/auth) does NOT need this and must not get it
  // added speculatively — the two configs' only structural difference is this module's custom
  // basePath (/api/platform-auth), combined with NEXTAUTH_URL=http://localhost:3000 not matching
  // the platform host (admin.localhost:3000) requests actually arrive on. Auth.js v5 only trusts
  // a request's own Host header over NEXTAUTH_URL when trustHost is explicitly true; without it,
  // a mismatched-host request's session lookup fails closed (no throw, just a null session) —
  // confirmed directly: adding this one line flips a real curl-with-valid-cookie request from a
  // false "unauthenticated" redirect back to /super-admin/login into the correct, real session.
  trustHost: true,
  session: { strategy: "database", maxAge: PLATFORM_SESSION_POLICY.idleSeconds, updateAge: 60 },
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
      delete (session as unknown as { sessionToken?: string }).sessionToken; // keep the token out of /api/auth/session JSON
      const ctx = (session as unknown as { __ctx?: SessionContextRow }).__ctx;
      delete (session as unknown as { __ctx?: unknown }).__ctx;
      const liveUser = ctx
        ? { id: ctx.user_id, name: ctx.user_name, email: ctx.user_email, tenantId: ctx.user_tenant_id, roles: ctx.user_roles as never, mfaEnabled: ctx.user_mfa_enabled, sessionVersion: ctx.user_session_version, emailVerified: ctx.user_email_verified }
        : null;
      if (ctx) (session as unknown as { __guard?: unknown }).__guard = guardDataFromRow(ctx);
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
