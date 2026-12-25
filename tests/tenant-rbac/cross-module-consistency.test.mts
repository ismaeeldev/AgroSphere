// Module 16.1 - static cross-module consistency checks (no DB, no network).
// Run: npx tsx tests/tenant-rbac/cross-module-consistency.test.mts
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..", "..");
const imp = (rel: string) => import(pathToFileURL(path.join(root, rel)).href);
let pass = 0;
const fails: string[] = [];
const ok = (c: boolean, m: string) => (c ? pass++ : fails.push(m));

const { AUDIT_ACTIONS } = await imp("lib/audit-actions.ts");
const labels = await imp("lib/audit/action-labels.ts");
const values = Object.values(AUDIT_ACTIONS) as string[];
ok(new Set(values).size === values.length, "AUDIT_ACTIONS has duplicate values");
for (const v of values) {
  ok(v in labels.AUDIT_ACTION_LABELS, `audit action ${v} has no label`);
  ok(["visible", "hidden"].includes(labels.AUDIT_ACTION_VISIBILITY[v]), `audit action ${v} is not classified visible/hidden`);
}
for (const k of Object.keys(labels.AUDIT_ACTION_VISIBILITY)) ok(values.includes(k), `visibility key ${k} not in registry`);

// every literal action written via auditLog.create* must be a registry value
for (const rel of ["lib/stripe/handlers/payment-confirmation.ts"]) {
  const src = readFileSync(path.join(root, rel), "utf8");
  for (const m of src.matchAll(/action:\s*"([a-z_]+)"/g)) ok(values.includes(m[1]), `${rel}: literal audit action ${m[1]} not in registry`);
}

// actions written outside the registry (frozen Module 8 webhook guards, moderation reopen, flag overrides) must be classified in EXTRA_ACTION_CLASSIFICATION
for (const rel of ["lib/stripe/webhook-guards.ts", "lib/moderation/queue.ts", "lib/platform-settings/flag-overrides.ts"]) {
  const src = readFileSync(path.join(root, rel), "utf8");
  for (const m of src.matchAll(/["']((?:stripe_webhook|moderation_reopened|feature_flag)_[a-z_]+)["']/g)) {
    ok(values.includes(m[1]) || m[1] in labels.EXTRA_ACTION_CLASSIFICATION, rel + ": audit action " + m[1] + " unclassified");
  }
}

// nav plan gates agree with the route guards behind them
const { PLAN_GATED_ROUTES } = await imp("lib/guards/plan-route-map.ts");
const nav = await imp("lib/dashboard-nav.ts");
const sections = nav.getVisibleNavSections(["tenant_owner"], "business");
for (const s of sections) {
  ok(existsSync(path.join(root, "app/(dashboard)", s.href, "page.tsx")), `nav link ${s.href} has no page`);
  const min = nav.NAV_MIN_PLAN[s.key];
  const gate = PLAN_GATED_ROUTES.find((g: { prefix: string }) => s.href === g.prefix || s.href.startsWith(g.prefix + "/"));
  if (min) ok(!!gate && gate.minimumPlan === min, `nav ${s.key} min plan ${min} != route gate ${gate?.minimumPlan}`);
}
const startup = nav.getVisibleNavSections(["tenant_owner"], "startup").map((s: { key: string }) => s.key);
for (const k of Object.keys(nav.NAV_MIN_PLAN)) ok(!startup.includes(k), `startup tenant sees plan-gated nav ${k}`);

// invoice register: every-plan feature (SRS 3.14.3), so no nav plan gate and no plan-route entry; roles = order detail read roles
ok(!("invoices" in nav.NAV_MIN_PLAN), "invoices must not be plan gated in NAV_MIN_PLAN");
ok(!PLAN_GATED_ROUTES.some((g: { prefix: string }) => "/dashboard/invoices".startsWith(g.prefix)), "invoices has a plan-route gate");
for (const r of ["tenant_owner", "tenant_admin", "order_manager", "finance_manager"]) ok(nav.getVisibleNavSections([r], "startup").some((s: { key: string }) => s.key === "invoices"), `${r} cannot see Invoices on startup`);
for (const r of ["product_manager", "content_manager"]) ok(!nav.getVisibleNavSections([r], "business").some((s: { key: string }) => s.key === "invoices"), `${r} sees Invoices`);

// tenant hard-delete purge covers customer-PII tenant tables
const purge = readFileSync(path.join(root, "lib/inngest/functions/tenant-deletion-expiry.ts"), "utf8");
for (const t of ["customerMessage", "newsletterSubscriber", "emailVerificationToken", "staffInvite", "notificationOutbox", "chatSession", "diagnosisRequest"]) {
  ok(purge.includes(`tx.${t}.deleteMany`), `tenant purge does not delete ${t}`);
}

console.log(`cross-module consistency: ${pass} passed, ${fails.length} failed`);
fails.forEach((f) => console.log("FAIL", f));
process.exit(fails.length ? 1 : 0);
