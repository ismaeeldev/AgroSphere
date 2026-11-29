// DEV-ONLY (audit C): REAL role x API matrix over HTTP against the production build. GET reads only + empty-body probes to nonexistent ids.
import { req, login } from "./audit-c-lib.mts";
const SUB = "aucc1";
const ROLES: Record<string, string> = { owner: "demo@agrosphere.com", admin: "admin@agrosphere.com", orders: "orders@agrosphere.com", finance: "finance@agrosphere.com", products: "products@agrosphere.com", content: "content@agrosphere.com", agent: "agent@agrosphere.com", customer: "farmer@agrosphere.com" };
const O = "owner", A = "admin", OM = "orders", FM = "finance", PM = "products", CM = "content", FO = "agent";
type E = { m: string; p: string; allow: string[]; body?: unknown };
const NX = "nonexistent_id_zz";
const E: E[] = [
  { m: "GET", p: "/api/dashboard/products?pageSize=1", allow: [O, A, PM] },
  { m: "GET", p: "/api/dashboard/categories", allow: [O, A, PM] },
  { m: "GET", p: "/api/dashboard/products/export", allow: [O, A, PM] },
  { m: "GET", p: "/api/dashboard/products/import", allow: [O, A, PM] },
  { m: "GET", p: "/api/dashboard/orders?pageSize=1", allow: [O, A, OM] },
  { m: "GET", p: "/api/dashboard/orders/export", allow: [O, A, OM] },
  { m: "GET", p: "/api/dashboard/orders/returns", allow: [O, A, OM] },
  { m: "GET", p: `/api/dashboard/orders/${NX}`, allow: [O, A, OM, FM] },
  { m: "POST", p: `/api/dashboard/orders/${NX}/refund`, allow: [O, A, FM], body: {} },
  { m: "POST", p: `/api/dashboard/orders/${NX}/transition`, allow: [O, A, OM], body: {} },
  { m: "GET", p: "/api/dashboard/invoices", allow: [O, A, OM, FM] },
  { m: "GET", p: "/api/dashboard/finance/overview", allow: [O, A, FM] },
  { m: "GET", p: "/api/dashboard/discounts", allow: [O, A, OM] },
  { m: "GET", p: "/api/dashboard/agents", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/case-studies", allow: [O, A, CM] },
  { m: "GET", p: "/api/dashboard/dosage-calculator/crops", allow: [O, A, PM] },
  { m: "GET", p: "/api/dashboard/customers", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/customers/export", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/reviews", allow: [O, A, PM] },
  { m: "GET", p: "/api/dashboard/support", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/support-inbox", allow: [O, A, OM] },
  { m: "GET", p: "/api/dashboard/settings/branding", allow: [O, A, CM] },
  { m: "GET", p: "/api/dashboard/settings/pages", allow: [O, A, CM] },
  { m: "GET", p: "/api/dashboard/settings/seo", allow: [O, A, CM] },
  { m: "GET", p: "/api/dashboard/settings/support", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/settings/policies", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/settings/timezone", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/settings/appearance", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/ai/documents", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/ai/chat-logs", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/ai/settings", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/bundles", allow: [O, A, PM] },
  { m: "GET", p: "/api/dashboard/audit", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/subscribers", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/subscribers/export", allow: [O, A] },
  { m: "GET", p: "/api/dashboard/staff", allow: [O, A] },
  { m: "POST", p: "/api/dashboard/staff/invite", allow: [O, A], body: {} },
  { m: "PATCH", p: `/api/dashboard/staff/${NX}/role`, allow: [O, A], body: {} },
  { m: "POST", p: "/api/dashboard/staff/transfer-ownership", allow: [O], body: {} },
  { m: "GET", p: "/api/dashboard/billing/subscribe", allow: [O] },
  { m: "GET", p: "/api/dashboard/billing/stripe/dashboard", allow: [O] },
  { m: "POST", p: "/api/dashboard/setup/dismiss", allow: [O, A], body: {} },
  { m: "GET", p: "/api/dashboard/low-stock-alerts", allow: [O, A, PM] },
  { m: "GET", p: "/api/dashboard/announcements", allow: [O, A, OM, FM, PM, CM, FO] },
  { m: "GET", p: "/api/dashboard/account/storage-usage", allow: [O, A, OM, FM, PM, CM, FO] },
];
const cookies: Record<string, string | null> = {};
for (const [k, e] of Object.entries(ROLES)) cookies[k] = await login(SUB, e);
const bad: string[] = []; let n = 0;
console.log("logins:", Object.entries(cookies).map(([k, v]) => `${k}=${v ? "ok" : "FAIL"}`).join(" "));
for (const e of E) {
  const row: string[] = [];
  for (const k of Object.keys(ROLES)) {
    const c = cookies[k]; if (!c) { row.push(`${k}:nologin`); continue; }
    const r = await req(SUB, e.m, e.p, { cookie: c, body: e.body });
    const allowedByCode = e.allow.includes(k);
    // allowed => not 401/403 (404/400/422/etc are fine; 5xx is a defect). denied => 401/403 or redirect 3xx.
    const denied = r.status === 401 || r.status === 403 || (r.status >= 300 && r.status < 400);
    n++;
    let ok = allowedByCode ? !denied && r.status < 500 : denied;
    // plan gates (402/403 with plan hint) for allowed roles are fine for note
    row.push(`${k}:${r.status}${ok ? "" : "!!"}`);
    if (!ok) bad.push(`${e.m} ${e.p} as ${k}: status ${r.status} expected ${allowedByCode ? "allowed" : "denied"} :: ${r.text.slice(0, 100)}`);
  }
  console.log(`${e.m} ${e.p.slice(0, 55).padEnd(55)} ${row.join(" ")}`);
}
console.log(`checked ${n}, mismatches ${bad.length}`); bad.forEach((b) => console.log("MISMATCH", b));
