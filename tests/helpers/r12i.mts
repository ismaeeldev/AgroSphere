// Shared helpers for the r12i suites: a session-layer stub (so REAL route handlers run with an "authenticated" tenant session
// while role / tenant-match / suspension / plan guards, CSRF, validation and the DB stay real), plus throwaway tenant fixtures
// and a generic tenant purge. Everything created here carries the tag in its ids/names and is removed by purgeTenant().
import path from "node:path";
import Module from "node:module";
import { AsyncLocalStorage } from "node:async_hooks";
import { NextRequest } from "next/server";

export const TAG = "r12i";
export const MARK = "r12imark";

export interface FakeWho {
  id: string;
  tenantId: string | null;
  roles: string[];
  name?: string;
  isImpersonation?: boolean;
}
// Identity is async-context local, so several route suites can run concurrently without sharing a session.
const als = new AsyncLocalStorage<{ who: FakeWho | null }>();
export function actAs(who: FakeWho | null): void {
  als.enterWith({ who });
}
export function isolated<T>(fn: () => Promise<T>): Promise<T> {
  return als.run({ who: null }, fn);
}
const cur = () => als.getStore()?.who ?? null;

function fakeSession(w: FakeWho | null) {
  if (!w) return null;
  return {
    user: { id: w.id, name: w.name ?? w.id, email: `${w.id}@r12i.invalid`, roles: w.roles, tenantId: w.tenantId, isImpersonation: w.isImpersonation ?? false, emailVerified: true, mfaEnabled: true, sessionVersion: 1 },
    expires: new Date(Date.now() + 3600_000).toISOString(),
  };
}

let installed = false;
/** Stub ONLY the session layer (lib/guards/require-session + the auth() accessors). Call once, BEFORE importing any route handler. */
export function installSessionStub(): void {
  if (installed) return;
  installed = true;
  const root = process.cwd();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const M = Module as any;
  const origLoad = M._load;
  M._load = function (request: string, parent: unknown, isMain: boolean) {
    const mod = origLoad.call(this, request, parent, isMain);
    let file = "";
    try {
      file = M._resolveFilename(request, parent, isMain).replace(/\\/g, "/");
    } catch {
      return mod;
    }
    if (file.endsWith("/lib/guards/require-session.ts")) {
      return {
        ...mod,
        requireSession: async () => {
          const s = fakeSession(cur());
          if (!s) {
            const { GuardError } = origLoad.call(this, path.join(root, "lib/guards/types.ts"), parent, false);
            throw new GuardError("unauthenticated", "No valid session", { redirectTo: "/dashboard/login" });
          }
          return { session: s, freshMfaEnabled: true, mfaVerified: true };
        },
      };
    }
    if (file.endsWith("/lib/guards/require-tenant-match.ts")) {
      // SA-A-17 made the real guard read the session cookie (next/headers cookies()) to delete the offending session, which needs a
      // request scope the route-call harness does not have. Same decision (tenant mismatch -> GuardError with the same redirect), minus
      // the cookie lookup and session delete, which are covered by the SA-A tests that run the real guard against a cookie jar.
      return {
        ...mod,
        requireTenantMatch: async (session: { user: { tenantId?: string | null } }, resolvedTenantId: string) => {
          if (session.user.tenantId === resolvedTenantId) return;
          const { GuardError } = origLoad.call(this, path.join(root, "lib/guards/types.ts"), parent, false);
          throw new GuardError("tenant_mismatch", "Session tenant does not match resolved tenant", { redirectTo: "/dashboard/login" });
        },
      };
    }
    if (/\/lib\/auth\/(tenant|platform)-auth\.ts$/.test(file)) return new Proxy(mod, { get: (t, k) => (k === "auth" ? async () => fakeSession(cur()) : t[k]) });
    return mod;
  };
}

export interface CallOpts {
  method?: string;
  query?: string;
  body?: unknown;
  tenantId: string;
  subdomain: string;
  origin?: string | null;
  params?: Record<string, string>;
  /** Extra request headers (e.g. Idempotency-Key). */
  headers?: Record<string, string>;
}
export interface CallResult {
  status: number;
  json: Record<string, unknown> & { error?: string; message?: string; retryable?: boolean };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function call(mod: any, o: CallOpts): Promise<CallResult> {
  // The shared Neon pool occasionally drops a websocket under parallel load (a 500 that is not reproducible): retry a 5xx once. A real bug 500s twice.
  const first = await callOnce(mod, o);
  if (first.status < 500) return first;
  await new Promise((r) => setTimeout(r, 800));
  return callOnce(mod, o);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function callOnce(mod: any, o: CallOpts): Promise<CallResult> {
  const method = o.method ?? "GET";
  const headers: Record<string, string> = { "x-tenant-id": o.tenantId, "x-tenant-subdomain": o.subdomain, "content-type": "application/json" };
  Object.assign(headers, o.headers ?? {});
  if (o.origin !== null) headers.origin = o.origin ?? `http://${o.subdomain}.localhost:3000`;
  const init: RequestInit = { method, headers };
  if (method !== "GET" && o.body !== undefined) init.body = JSON.stringify(o.body);
  const req = new NextRequest(`http://${o.subdomain}.localhost:3000/api/x${o.query ? (o.query.startsWith("?") ? o.query : "?" + o.query) : ""}`, init as never);
  try {
    const res: Response = await mod[method](req, { params: Promise.resolve(o.params ?? {}) });
    const json = (await res.clone().json().catch(() => ({}))) as CallResult["json"];
    return { status: res.status, json };
  } catch (e) {
    const digest = String((e as { digest?: string })?.digest ?? "");
    if (digest.startsWith("NEXT_REDIRECT")) return { status: 307, json: { error: "redirect" } };
    throw e;
  }
}

/** Generic purge of everything a throwaway tenant owns (every table with a "tenantId" column), then the tenant row. */
export async function purgeTenant(tenantId: string): Promise<void> {
  // Safety: an undefined/odd id must never reach the generic delete passes (purgeTenant(T.id) on a string id is `undefined`).
  if (typeof tenantId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(tenantId)) throw new Error(`purgeTenant: refusing an invalid tenant id (${typeof tenantId})`);
  const { prisma } = await import("../../lib/prisma");
  const { withTenantContext } = await import("../../lib/auth-db");
  const tables = (await prisma.$queryRaw<{ table_name: string }[]>`SELECT DISTINCT table_name::text AS table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'tenantId'`).map((r) => r.table_name).filter((t) => t !== "Tenant");
  // Children without a tenantId column first (removed through their parent), then the generic passes.
  await withTenantContext(tenantId, async (tx) => {
    await tx.$executeRawUnsafe(`DELETE FROM "OrderItem" WHERE "orderId" IN (SELECT id FROM "Order" WHERE "tenantId" = $1)`, tenantId);
    // Chat messages have no tenantId column and a RESTRICT foreign key to ChatSession: remove them before the sessions.
    await tx.$executeRawUnsafe(`DELETE FROM "ChatMessage" WHERE "chatSessionId" IN (SELECT id FROM "ChatSession" WHERE "tenantId" = $1)`, tenantId);
    // 17.13: PageRedirect points at CustomPage (FK); redirects first so the generic pass never depends on cascade order (both tables also carry tenantId and are covered generically).
    await tx.$executeRawUnsafe(`DELETE FROM "PageRedirect" WHERE "tenantId" = $1`, tenantId);
  }).catch(() => 0);
  let remaining = tables;
  for (let pass = 0; pass < 6 && remaining.length; pass++) {
    const next: string[] = [];
    for (const t of remaining) {
      try {
        await withTenantContext(tenantId, async (tx) => {
          // AuditLog is append-only; its own retention sweep opens this transaction-local switch. Test cleanup of throwaway tenants only.
          await tx.$executeRaw`SELECT set_config('app.audit_retention', 'on', true)`;
          return tx.$executeRawUnsafe(`DELETE FROM "${t}" WHERE "tenantId" = $1`, tenantId);
        });
      } catch {
        next.push(t);
      }
    }
    if (next.length === remaining.length) break;
    remaining = next;
  }
  await prisma.tenant.deleteMany({ where: { id: tenantId } });
  // Cloudinary folder of the throwaway tenant (best effort, never throws; no-op without credentials).
  try {
    const { purgeTenantCloudinaryAssets } = await import("../../lib/cloudinary/purge-tenant-assets");
    if (process.env.CLOUDINARY_API_SECRET) await purgeTenantCloudinaryAssets(tenantId);
  } catch {
    /* best effort */
  }
}

export async function createTenant(sub: string, plan: "startup" | "standard" | "business", name: string): Promise<string> {
  const { prisma } = await import("../../lib/prisma");
  const t = await prisma.tenant.create({
    data: { name, subdomain: sub, businessCategory: "Synthetic test data", status: "active", plan, ownerName: "r12i Owner", ownerEmail: `owner@${sub}.example.test`, setupChecklistDismissedAt: new Date() },
    select: { id: true },
  });
  return t.id;
}
