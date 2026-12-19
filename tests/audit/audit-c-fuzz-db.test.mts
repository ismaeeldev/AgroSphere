// Audit C - generic junk-input fuzz over EVERY tenant dashboard route handler in scope (real handlers, real Neon, ONE throwaway business tenant,
// purged at the end). Asserts: no handler answers 5xx for malformed / hostile input (null bytes, huge numbers, wrong types, array bodies,
// nested junk, hostile query strings). Excluded on purpose (side effects / owned by other agents): billing, mfa, password, staff invite/transfer,
// orders/*, multipart uploads.
// Run: npx tsx --env-file=.env.local tests/audit/audit-c-fuzz-db.test.mts
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { actAs, call, createTenant, installSessionStub, purgeTenant } from "../helpers/r12i.mts";

installSessionStub();
const root = path.resolve("app/api/dashboard");
const skip = new RegExp(["billing", "(^|/)mfa/", "account/password", "staff/(invite|accept-invite|transfer-ownership)", "(^|/)orders/", "upload", "products/import$", "ai/documents$", "^support/", "account/profile", "finance/overview", "invoices"].join("|"));
const files: string[] = [];
(function walk(d: string) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name === "route.ts") files.push(p);
  }
})(root);

const run = Date.now().toString(36);
const sub = `auditcf-${run}`;
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const T = await createTenant(sub, "business", `auditc fuzz ${run}`);
const OWNER = `auditcf_owner_${run}`;
const NUL = "a\u0000b";
const keys = ["name", "title", "description", "body", "message", "email", "q", "search", "reason", "note", "subject", "slug", "sku", "code", "text", "label", "url", "image", "icon", "content", "metaTitle", "metaDescription", "crop", "location", "headline", "tagline", "address", "phone", "timezone", "currency", "status", "role", "action", "type", "key", "value", "pageKey", "section", "id", "ids", "productId", "categoryId", "price", "stock", "quantity", "amount", "percent", "enabled", "isActive", "isEnabled", "rating", "page", "pageSize", "limit"];
const bodies: [string, unknown][] = [
  ["null-byte strings", Object.fromEntries(keys.map((k) => [k, NUL]))],
  ["huge numbers", Object.fromEntries(keys.map((k) => [k, 1e308]))],
  ["negative numbers", Object.fromEntries(keys.map((k) => [k, -1]))],
  ["wrong types (objects)", Object.fromEntries(keys.map((k) => [k, { a: [1, { b: null }] }]))],
  ["arrays", Object.fromEntries(keys.map((k) => [k, [NUL, 1, null]]))],
  ["nulls", Object.fromEntries(keys.map((k) => [k, null]))],
  ["booleans", Object.fromEntries(keys.map((k) => [k, true]))],
  ["emoji/rtl/script", Object.fromEntries(keys.map((k) => [k, "‮<script>alert(1)</script>🌱' OR 1=1--"]))],
  ["array body", [1, 2, 3]],
  ["string body", "x"],
  ["number body", 5],
  ["null body", null],
  ["empty object", {}],
];
const queries = ["", "?page=-1&pageSize=1e9&q=" + encodeURIComponent(NUL), "?page=NaN&pageSize=0&sort=;drop&dir=sideways", "?from=garbage&to=2999-99-99&range=%00", "?status=%00&q=%25_%5C&cursor=%00", "?" + "q=x&".repeat(50) + "page=99999999999999999999"];
const fails: string[] = [];
let n = 0;
try {
  await withTenantContext(T, (tx) => tx.user.create({ data: { id: OWNER, tenantId: T, roles: ["tenant_owner"], name: "owner", email: `${OWNER}@example.test`, passwordHash: "x" } }));
  actAs({ id: OWNER, tenantId: T, roles: ["tenant_owner"] });
  for (const f of files.sort()) {
    const rel = path.relative(root, f).split(path.sep).join("/");
    if (skip.test(rel)) continue;
    const mod = await import(pathToFileURL(f).href).catch((e) => ({ __err: String(e).slice(0, 80) }));
    if ((mod as { __err?: string }).__err) { fails.push(`${rel}: import failed ${(mod as { __err: string }).__err}`); continue; }
    const params: Record<string, string> = {};
    for (const m of rel.matchAll(/\[(\w+)\]/g)) params[m[1]] = "nonexistent_id_0000";
    const base = { tenantId: T, subdomain: sub, params };
    for (const method of ["GET", "DELETE"] as const) {
      if (!(mod as Record<string, unknown>)[method]) continue;
      if (method === "DELETE" && !Object.keys(params).length) continue; // never mass-delete a collection
      for (const q of method === "GET" ? queries : [""]) {
        const r = await call(mod, { ...base, method, query: q }).catch((e) => ({ status: 599, json: { message: String(e).slice(0, 100) } }));
        n++;
        if (r.status >= 500) fails.push(`${method} ${rel}${q.slice(0, 40)} -> ${r.status} ${r.json.error ?? ""} ${String(r.json.message ?? "").slice(0, 80)}`);
      }
    }
    for (const method of ["POST", "PUT", "PATCH"] as const) {
      if (!(mod as Record<string, unknown>)[method]) continue;
      for (const [label, body] of bodies) {
        const r = await call(mod, { ...base, method, body }).catch((e) => ({ status: 599, json: { message: String(e).slice(0, 100) } }));
        n++;
        if (r.status >= 500) fails.push(`${method} ${rel} [${label}] -> ${r.status} ${r.json.error ?? ""} ${String(r.json.message ?? "").slice(0, 80)}`);
      }
    }
  }
} finally {
  await purgeTenant(T);
  await prisma.$disconnect();
}
console.log(`requests: ${n}, 5xx findings: ${fails.length}`);
for (const f of fails) console.log("FAIL " + f);
process.exit(fails.length ? 1 : 0);
