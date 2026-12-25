// Module 14 counter-test: per-role authorization differential over EVERY app/api route handler.
// Each route handler is invoked for real (guards, CSRF, validation) with the session layer stubbed so the SAME handler can be
// driven as: anonymous, customer, each tenant staff role, platform_staff and platform_owner. Mutating calls send an EMPTY body
// to a nonexistent id, so an allowed role stops at validation/404 and nothing is written.
// Asserts (exit 1 on any violation): anonymous + customer never pass a staff route; tenant roles never pass /super-admin;
// platform roles never pass /dashboard (no tenant match); owner is a superset of every other tenant role; platform_owner is a
// superset of platform_staff; no handler 5xx for any role. Prints the matrix with --matrix.
// Run: npx tsx --env-file=.env.local scripts/audit/qa-route-authz-matrix.mts [--matrix] [--tenant=<tenantId>] [--shard=k/n]
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { NextRequest } from "next/server";

const ROOT = process.cwd();
const ROLES = ["anonymous", "customer", "field_officer", "content_manager", "product_manager", "finance_manager", "order_manager", "tenant_admin", "tenant_owner", "platform_staff", "platform_owner"] as const;
type Who = (typeof ROLES)[number];
const TENANT_ID = (process.argv.find((a) => a.startsWith("--tenant="))?.slice(9) ?? "qa-tenant-id");
const state: { who: Who } = { who: "anonymous" };

function fakeSession(who: Who) {
  if (who === "anonymous") return null;
  const platform = who.startsWith("platform_");
  return {
    user: { id: `qa-${who}`, name: who, email: `${who}@qa.invalid`, roles: [who], tenantId: platform ? null : TENANT_ID, isImpersonation: false, emailVerified: true, mfaEnabled: true, sessionVersion: 1 },
    expires: new Date(Date.now() + 3600_000).toISOString(),
  };
}

// Stub ONLY the session layer; role / tenant-match / mfa / impersonation / plan guards and the handlers themselves are real.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const M = Module as any;
const origLoad = M._load;
M._load = function (request: string, parent: unknown, isMain: boolean) {
  const mod = origLoad.call(this, request, parent, isMain);
  let file = "";
  try { file = M._resolveFilename(request, parent, isMain).replace(/\\/g, "/"); } catch { return mod; }
  if (file.endsWith("/lib/guards/require-session.ts")) {
    return {
      ...mod,
      requireSession: async () => {
        const s = fakeSession(state.who);
        if (!s) {
          const { GuardError } = origLoad.call(this, path.join(ROOT, "lib/guards/types.ts"), parent, false);
          throw new GuardError("unauthenticated", "No valid session", { redirectTo: "/dashboard/login" });
        }
        return { session: s, freshMfaEnabled: true, mfaVerified: true };
      },
    };
  }
  if (/\/lib\/auth\/(tenant|platform)-auth\.ts$/.test(file)) return new Proxy(mod, { get: (t, k) => (k === "auth" ? async () => fakeSession(state.who) : t[k]) });
  return mod;
};

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
function walk(d: string, out: string[] = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "route.ts") out.push(p);
  }
  return out;
}

// Webhook / queue / auth / public-form routes are covered by check:routes + their own suites (signature, limiter); invoking them here would send mail or touch auth state.
const SKIP = ["app/api/webhooks", "app/api/inngest", "app/api/auth/", "app/api/platform-auth", "app/api/contact", "app/api/get-started", "app/api/customer/signup", "app/api/customer/login", "app/api/customer/verify-email/resend"];

// Under /dashboard but PUBLIC by design (same allowlist as check:routes PUBLIC_ROUTES): the invitee has no session; the 256-bit single-use token is the credential.
const PUBLIC_BY_DESIGN = new Set(["app/api/dashboard/staff/accept-invite/route.ts"]);
// These call next/headers headers() outside a Next request scope, so a bare handler invocation 5xx/503s for EVERY role (harness limit, not a guard result).
// They are public storefront routes; their anonymous behaviour is probed live over HTTP instead (see the report).
const HARNESS_LIMITED = new Set(["app/api/storefront/bundles/cart/route.ts", "app/api/storefront/field-officers/route.ts", "app/api/storefront/field-officers/[listingId]/reveal-contact/route.ts"]);

type Cell = { status: number; code: string };
const rows: { rel: string; method: string; cells: Record<Who, Cell> }[] = [];
const violations: string[] = [];
const denied = (c: Cell) => c.status === 401 || (c.status === 403 && c.code !== "invalid_origin") || c.status === 307 || c.status === 308;
const passed = (c: Cell) => !denied(c) && c.status < 500;
const TENANT_STAFF: Who[] = ["field_officer", "content_manager", "product_manager", "finance_manager", "order_manager", "tenant_admin", "tenant_owner"];

const SHARD = (process.argv.find((a) => a.startsWith("--shard="))?.slice(8).split("/").map(Number) ?? [0, 1]); // "k/n": run every n-th route file (the full matrix is ~2000 live invocations)
let idx = -1;
for (const file of walk(path.join(ROOT, "app/api")).sort()) {
  idx++;
  if (idx % SHARD[1] !== SHARD[0]) continue;
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  if (SKIP.some((p) => rel.startsWith(p))) continue;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mod: any = await import("file:///" + file.replace(/\\/g, "/"));
  const url = "http://localhost:3000/" + rel.replace(/^app\//, "").replace(/\/route\.ts$/, "").replace(/\[\.\.\.[^\]]+\]/g, "qa-x").replace(/\[[^\]]+\]/g, "qa-nonexistent");
  const params = Object.fromEntries([...rel.matchAll(/\[(?:\.\.\.)?([^\]]+)\]/g)].map((m) => [m[1], "qa-nonexistent"]));
  for (const method of METHODS) {
    if (typeof mod[method] !== "function") continue;
    const cells = {} as Record<Who, Cell>;
    for (const who of ROLES) {
      state.who = who;
      const init: RequestInit = { method, headers: { origin: "http://localhost:3000", "x-tenant-id": TENANT_ID, "x-tenant-subdomain": "qa", "content-type": "application/json" } };
      if (method !== "GET") init.body = "{}";
      try {
        const res: Response = await mod[method](new NextRequest(url, init as never), { params: Promise.resolve(params) });
        let code = "";
        try { code = ((await res.clone().json()) as { error?: string })?.error ?? ""; } catch { /* non-JSON body */ }
        cells[who] = { status: res.status, code };
      } catch (e) {
        const digest = String((e as { digest?: string })?.digest ?? "");
        cells[who] = { status: digest.startsWith("NEXT_REDIRECT") ? 307 : 599, code: String((e as Error)?.message ?? e).slice(0, 80) };
      }
    }
    rows.push({ rel, method, cells });
    const tag = `${method} ${rel}`;
    if (HARNESS_LIMITED.has(rel) || PUBLIC_BY_DESIGN.has(rel)) continue;
    const dash = rel.startsWith("app/api/dashboard/");
    const sa = rel.startsWith("app/api/super-admin/");
    for (const who of ROLES) if (cells[who].status >= 500) violations.push(`${tag}: ${who} -> ${cells[who].status} ${cells[who].code}`);
    if (dash || sa) {
      if (passed(cells.anonymous)) violations.push(`${tag}: ANONYMOUS passed the guard (${cells.anonymous.status})`);
      if (passed(cells.customer)) violations.push(`${tag}: customer passed a staff route (${cells.customer.status})`);
    }
    if (sa) for (const who of TENANT_STAFF) if (passed(cells[who])) violations.push(`${tag}: tenant role ${who} passed /super-admin (${cells[who].status})`);
    if (dash) for (const who of ["platform_staff", "platform_owner"] as Who[]) if (passed(cells[who])) violations.push(`${tag}: ${who} passed /dashboard without impersonation (${cells[who].status})`);
    if (dash) for (const who of TENANT_STAFF) if (passed(cells[who]) && !passed(cells.tenant_owner)) violations.push(`${tag}: ${who} allowed but tenant_owner denied (${cells.tenant_owner.status})`);
    if (sa && passed(cells.platform_staff) && !passed(cells.platform_owner)) violations.push(`${tag}: platform_staff allowed but platform_owner denied`);
  }
}

if (process.argv.includes("--matrix")) {
  console.log("legend: P=passed guard  -=denied  ?=error   cols: " + ROLES.join(" "));
  for (const r of rows) console.log(r.method.padEnd(6), r.rel.replace("app/api/", "").padEnd(60), ROLES.map((w) => (passed(r.cells[w]) ? "P" : denied(r.cells[w]) ? "-" : "?")).join(" "));
}
console.log(`route handlers: ${rows.length}; roles: ${ROLES.length}; invocations: ${rows.length * ROLES.length}`);
console.log(violations.length ? violations.join("\n") : "AUTHZ MATRIX OK");
process.exit(violations.length ? 1 : 0);
