// Audit C round 5 regression: C-004, C-005, SD-223, SD-219 remainder, SD-209/238, SD-232, SD-205, SD-214, pending login.
import fs from "node:fs";
import { returnEligibility } from "../../lib/store-policies/shared";
import { SPEND_STATUSES } from "../../lib/customers/shared";
import { REVENUE_STATUSES } from "../../lib/finance/queries";
let fails = 0;
const ok = (n: string, c: boolean) => { if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${n}`); };
const read = (p: string) => fs.readFileSync(p, "utf8");

const exp = read("app/api/dashboard/orders/export/route.ts");
ok("C-004 export filename + header name the view", exp.includes("orders-${viewName}-") && exp.includes('"X-Export-View"'));
ok("C-004 button label names the view", read("components/dashboard/orders/OrdersListClient.tsx").includes("Export CSV (active)"));

const inv = read("app/api/dashboard/staff/invite/route.ts");
ok("C-005 invite email failure returns success emailSent:false", inv.includes("emailSent = false") && !inv.includes('"invite_failed", message: "The invite could not be sent') || (inv.includes("emailSent: false") && inv.indexOf("sendEmailOrThrow({") > inv.indexOf("invite_failed")));
ok("C-005 resend no longer 500s after commit", !read("app/api/dashboard/staff/invite/[id]/resend/route.ts").includes("resend_failed"));

const mfa = read("lib/guards/require-mfa.ts");
ok("SD-223 admin gated for staff removal", mfa.includes('context === "dashboard-staff-removal" && session.user.roles.includes("tenant_admin")'));
ok("SD-223 role change uses the gate", read("app/api/dashboard/staff/[id]/role/route.ts").includes('"dashboard-staff-removal"'));

for (const [f, a] of [
  ["app/api/dashboard/orders/[id]/notes/route.ts", "ORDER_NOTE_ADDED"],
  ["app/api/dashboard/orders/[id]/notes/[noteId]/route.ts", "ORDER_NOTE_EDITED"],
  ["app/api/dashboard/orders/[id]/notes/[noteId]/route.ts", "ORDER_NOTE_DELETED"],
  ["app/api/dashboard/ai/diagnosis-rules/route.ts", "DIAGNOSIS_RULE_CHANGED"],
]) ok(`${a} audited in ${f}`, read(f).includes(`AUDIT_ACTIONS.${a}`));
for (const f of ["agents", "case-studies", "categories", "products", "settings"]) ok(`image upload audited: ${f}`, read(`app/api/dashboard/${f}/upload-image/route.ts`).includes("auditImageUpload("));
ok("product label upload audited", read("app/api/dashboard/products/upload-label/route.ts").includes("auditImageUpload("));
const labels = read("lib/audit/action-labels.ts");
for (const v of ["order_note_added", "order_note_edited", "order_note_deleted", "diagnosis_rule_changed", "image_uploaded"]) ok(`label+visibility ${v}`, (labels.match(new RegExp(`${v}:`, "g")) ?? []).length >= 2);

// SD-209/238: customer/analytics spend = finance revenue statuses minus oversold (documented), nothing else differs.
const fin = new Set<string>(REVENUE_STATUSES); fin.delete("payment_confirmed_oversold");
ok("SD-238 spend statuses == finance statuses minus oversold", fin.size === SPEND_STATUSES.length && SPEND_STATUSES.every((s) => fin.has(s)));
ok("SD-209 CLV labelled", read("components/dashboard/analytics/Reports.tsx").includes("tax included"));

// SD-232
const now = new Date("2026-11-20T00:00:00Z");
const created = new Date("2026-10-01T00:00:00Z");
const delivered = new Date("2026-11-15T00:00:00Z");
const base = { status: "delivered", createdAt: created, now, windowDays: 30, hasPolicy: true, hasOpenRequest: false };
ok("SD-232 expired by creation when never delivered (fallback)", returnEligibility({ ...base, deliveredAt: null }).ok === false);
ok("SD-232 window starts at delivery", returnEligibility({ ...base, deliveredAt: delivered }).ok === true);
ok("SD-232 expired 31d after delivery", returnEligibility({ ...base, deliveredAt: new Date("2026-10-15T00:00:00Z") }).ok === false);
ok("SD-232 deliveredAt set by state machine", read("lib/orders/state-machine.ts").includes("deliveredAt: new Date()"));

// SD-205
const { getPayouts } = await import("../../lib/finance/queries");
ok("SD-205 getPayouts implemented (no stub)", !read("lib/finance/queries.ts").includes("MODULE 8 SEAM") && typeof getPayouts === "function");
ok("SD-205 returns [] on Stripe error path", read("lib/finance/queries.ts").includes('console.warn("[finance] getPayouts failed:"'));

// SD-214
const eng = read("lib/product-import/engine.ts");
ok("SD-214 update is opt-in (default create-only)", eng.includes("env.updateExisting &&") && read("app/api/dashboard/products/import/[id]/start/route.ts").includes("updateExisting === true"));
ok("SD-214 duplicate still rejected when not opted in", eng.includes('throw new RowFailure("duplicate_sku"'));

// Pending login
ok("pending tenant login shows notice", read("app/(dashboard)/dashboard/login/layout.tsx").includes('tenant.status === "pending"'));

if (fails) { console.error(`${fails} failed`); process.exit(1); }
console.log("audit-c5 regression: all passed");
