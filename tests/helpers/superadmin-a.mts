// Shared fixtures for the Super Admin area-A attack tests (tests/superadmin-a-*.test.mts).
// Replaces next/headers IN THE REQUIRE CACHE (cookies + headers) so the REAL next-auth / guard / route code runs against a cookie jar
// the test controls. Throwaway platform users carry the tag in their email and are removed by cleanupPlatformUsers().
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import bcrypt from "bcryptjs";

export const jar: { tenant?: string; platform?: string; host: string } = { host: "admin.localhost:3000" };
const req = createRequire(import.meta.url);

export function installCookieJar(): void {
  const realHeaders = req("next/headers");
  const names = (): Record<string, string | undefined> => ({
    "agrosphere.tenant-session-token": jar.tenant,
    "agrosphere.platform-session-token": jar.platform,
  });
  const fakeStore = () => {
    const n = names();
    return {
      get: (k: string) => (n[k] ? { name: k, value: n[k] } : undefined),
      getAll: () => Object.entries(n).filter(([, v]) => v).map(([name, value]) => ({ name, value })),
      has: (k: string) => !!n[k],
      set: () => undefined,
      delete: () => undefined,
    };
  };
  const fakeHeaders = () =>
    new Headers({
      cookie: Object.entries(names()).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join("; "),
      host: jar.host,
      "x-forwarded-host": jar.host,
      "x-forwarded-proto": "http",
    });
  const resolved = req.resolve("next/headers");
  req.cache[resolved]!.exports = { ...realHeaders, cookies: async () => fakeStore(), headers: async () => fakeHeaders() };
}

export const tok = () => randomBytes(24).toString("hex");
export const future = (ms = 3600_000) => new Date(Date.now() + ms);
export const TAG = "sa-a";
const created: string[] = [];

export async function createPlatformUser(roles: ("platform_owner" | "platform_staff")[], opts: { password?: string; mfaSecretPlain?: string } = {}) {
  const { withPlatformContext } = await import("../../lib/auth-db");
  const { encrypt } = await import("../../lib/encryption");
  const email = `${TAG}-${randomBytes(5).toString("hex")}@example.test`;
  const passwordHash = await bcrypt.hash(opts.password ?? "Correct-Horse-Battery-9", 4);
  const u = await withPlatformContext((tx) =>
    tx.user.create({
      data: { tenantId: null, roles, name: `SA-A ${roles[0]}`, email, emailVerified: new Date(), passwordHash, mfaEnabled: !!opts.mfaSecretPlain, mfaSecret: opts.mfaSecretPlain ? encrypt(opts.mfaSecretPlain) : null, sessionVersion: 1 },
      select: { id: true, email: true },
    })
  );
  created.push(u.id);
  return u;
}

export async function mkSession(userId: string, extra: Record<string, unknown> = {}) {
  const { prisma } = await import("../../lib/prisma");
  const { hashSessionToken } = await import("../../lib/auth/session-token");
  const raw = tok();
  const row = await prisma.session.create({ data: { sessionToken: hashSessionToken(raw), userId, expires: future(), sessionVersionAtCreation: 1, ...extra } as never });
  return { ...row, raw };
}

/** Invoke a route handler as a browser on the platform host with the given raw platform session cookie. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function callPlatform(mod: any, method: string, path: string, o: { cookie?: string; body?: unknown; origin?: string | null; params?: Record<string, string>; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { host: "admin.localhost:3000", "content-type": "application/json", ...(o.headers ?? {}) };
  if (o.origin !== null) headers.origin = o.origin ?? "http://admin.localhost:3000";
  if (o.cookie && !headers.cookie) headers.cookie = `agrosphere.platform-session-token=${o.cookie}`;
  const init: RequestInit = { method, headers };
  if (method !== "GET" && o.body !== undefined) init.body = JSON.stringify(o.body);
  const r = new NextRequest(`http://admin.localhost:3000${path}`, init as never);
  const res: Response = await mod[method](r, { params: Promise.resolve(o.params ?? {}) });
  const json = (await res.clone().json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
  return { status: res.status, json, res };
}

export async function cleanupPlatformUsers(): Promise<void> {
  const { prisma } = await import("../../lib/prisma");
  const { withPlatformContext } = await import("../../lib/auth-db");
  if (!created.length) return;
  await prisma.session.deleteMany({ where: { userId: { in: created } } }).catch(() => 0);
  await withPlatformContext(async (tx) => {
    // AuditLog is append-only; the retention switch is the only delete path. Test cleanup of throwaway actors only.
    await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
    await tx.auditLog.deleteMany({ where: { actorUserId: { in: created } } });
    await tx.impersonationSession.deleteMany({ where: { adminUserId: { in: created } } }).catch(() => 0);
    await tx.user.deleteMany({ where: { id: { in: created } } });
  }).catch((e: Error) => console.log("cleanup", e.message));
}
