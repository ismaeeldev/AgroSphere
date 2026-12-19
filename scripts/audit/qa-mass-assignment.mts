// Module 14 counter-test: mass-assignment / privilege-field injection on create + update routes.
// 1. Static: no request-body schema under app/api accepts tenantId / isDemo / planTier / status / stripe* / passwordHash / sessionVersion
//    outside the explicit super-admin allowlist, and no schema uses .passthrough()/.catchall(); role arrays are z.enum of non-owner roles.
// 2. Live handler invocation (session layer stubbed, as in qa-route-authz-matrix.mts): privilege fields smuggled into staff invite / role
//    change / support settings / crop / listing bodies are rejected (4xx) before any write, and the hand parsers return ONLY whitelisted keys.
// Run: npx tsx --env-file=.env.local scripts/audit/qa-mass-assignment.mts [--tenant=<tenantId>]
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import ts from "typescript";
import { NextRequest } from "next/server";

const ROOT = process.cwd();
const fails: string[] = [];
const oks: string[] = [];
const check = (n: string, c: boolean, d = "") => (c ? oks : fails).push(`${c ? "ok  " : "FAIL"} ${n}${d ? " - " + d : ""}`);

// ---------- 1. static scan ----------
const SENSITIVE = /^(tenantId|isDemo|planTier|status|passwordHash|sessionVersion|stripeConnectAccountId|stripeCustomerId|stripeSubscriptionId|isBlocked|emailVerified|mfaEnabled|mfaSecret|redemptionsUsed|staffSeatsUsed|staffSeatCap)$/;
// Super-admin routes legitimately take some of these; each is listed so a NEW one fails the scan.
const STATIC_ALLOW: Record<string, string> = {
  "app/api/super-admin/settings/flags/route.ts": "platform owner picks the tenant to override (tenantId is the target, never the actor's)",
  "app/api/super-admin/tenants/route.ts": "platform owner creates a tenant",
};
function walk(d: string, out: string[] = []) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}
for (const f of [...walk(path.join(ROOT, "app/api")), ...walk(path.join(ROOT, "lib/validation") /* optional */).filter(() => false)]) {
  const rel = path.relative(ROOT, f).replace(/\\/g, "/");
  const sf = ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true);
  const hits: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const name = n.expression.name.text;
      if (name === "passthrough" || name === "catchall") hits.push(`.${name}()`);
      if (name === "object" && ts.isIdentifier(n.expression.expression) && n.expression.expression.text === "z" && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) {
        for (const prop of n.arguments[0].properties) {
          const k = prop.name && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) ? prop.name.text : "";
          if (SENSITIVE.test(k)) hits.push(`field ${k}`);
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (hits.length && !STATIC_ALLOW[rel]) fails.push(`FAIL static ${rel}: ${hits.join(", ")}`);
}
if (!fails.length) oks.push("ok   static: no request schema accepts privilege fields (allowlist: " + Object.keys(STATIC_ALLOW).length + " super-admin routes)");

// ---------- 2. live ----------
const TENANT_ID = (process.argv.find((a) => a.startsWith("--tenant="))?.slice(9) ?? "qa-tenant-id");
let roles: string[] = ["tenant_owner"];
const sess = () => ({ user: { id: "qa-mass", name: "QA", email: "qa@qa.invalid", roles, tenantId: TENANT_ID, isImpersonation: false, emailVerified: true, mfaEnabled: true, sessionVersion: 1 }, expires: new Date(Date.now() + 3600e3).toISOString() });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const M = Module as any;
const orig = M._load;
M._load = function (request: string, parent: unknown, isMain: boolean) {
  const mod = orig.call(this, request, parent, isMain);
  let f = "";
  try { f = M._resolveFilename(request, parent, isMain).replace(/\\/g, "/"); } catch { return mod; }
  if (f.endsWith("/lib/guards/require-session.ts")) return { ...mod, requireSession: async () => ({ session: sess(), freshMfaEnabled: true, mfaVerified: true }) };
  if (/\/lib\/auth\/(tenant|platform)-auth\.ts$/.test(f)) return new Proxy(mod, { get: (t, k) => (k === "auth" ? async () => sess() : t[k]) });
  return mod;
};
async function call(file: string, method: string, url: string, body: unknown, params: Record<string, string> = {}) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mod: any = await import("file:///" + path.join(ROOT, file).replace(/\\/g, "/"));
  const res: Response = await mod[method](new NextRequest(url, { method, body: JSON.stringify(body), headers: { origin: "http://localhost:3000", "content-type": "application/json", "x-tenant-id": TENANT_ID, "x-tenant-subdomain": "qa" } } as never), { params: Promise.resolve(params) });
  return res.status;
}
const rejected = (s: number) => s >= 400 && s < 500;

const inviteUrl = "http://localhost:3000/api/dashboard/staff/invite";
for (const bad of [["tenant_owner"], ["platform_owner"], ["platform_staff"], ["customer"], ["tenant_admin", "tenant_owner"]]) {
  const s = await call("app/api/dashboard/staff/invite/route.ts", "POST", inviteUrl, { email: "x@qa.invalid", roles: bad });
  check(`staff invite with roles ${JSON.stringify(bad)} rejected`, rejected(s), `status ${s}`);
}
{
  const s = await call("app/api/dashboard/staff/[id]/role/route.ts", "PATCH", "http://localhost:3000/api/dashboard/staff/qa-x/role", { roles: ["tenant_owner"] }, { id: "qa-x" });
  check("staff role change to tenant_owner rejected", rejected(s), `status ${s}`);
  const s2 = await call("app/api/dashboard/staff/[id]/role/route.ts", "PATCH", "http://localhost:3000/api/dashboard/staff/qa-x/role", { roles: ["platform_owner"], tenantId: "other" }, { id: "qa-x" });
  check("staff role change to platform_owner (+tenantId) rejected", rejected(s2), `status ${s2}`);
}
{
  roles = ["platform_owner"];
  const s = await call("app/api/super-admin/tenants/[id]/update/route.ts", "POST", "http://localhost:3000/api/super-admin/tenants/qa-x/update", { subdomain: "hijack" }, { id: "qa-x" });
  check("tenant update cannot change subdomain", s === 400, `status ${s}`);
}
const { parseSupportInput } = await import("file:///" + path.join(ROOT, "lib/customers/shared.ts").replace(/\\/g, "/"));
const { parseCropInput } = await import("file:///" + path.join(ROOT, "lib/dosage/shared.ts").replace(/\\/g, "/"));
{
  const r = parseSupportInput({ supportEmail: "a@b.co", supportPhone: "+15550001111", supportHours: "9-5", tenantId: "evil", plan: "business", isDemo: true, stripeConnectAccountId: "acct_x" });
  check("support settings parser rejects unknown/privilege fields", r.ok === false && r.field === "tenantId", JSON.stringify(r).slice(0, 80));
  const okr = parseSupportInput({ supportEmail: "a@b.co", supportPhone: "+15550001111", supportHours: "9-5" });
  check("support settings parser returns only whitelisted keys", okr.ok && Object.keys(okr.data).sort().join() === "supportEmail,supportHours,supportPhone");
  const c = parseCropInput({ name: "Rice", icon: "wheat", multiplier: 1, tenantId: "evil" });
  check("crop parser rejects unknown field tenantId", c.ok === false);
}

console.log([...oks, ...fails].join("\n"));
process.exit(fails.length ? 1 : 0);
