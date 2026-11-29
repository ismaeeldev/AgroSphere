// DEV-ONLY (audit C): IDOR - tenant aucc1 owner session against aucc2's real ids on every dashboard resource.
import { req, login } from "./audit-c-lib.mts";
const A = "aucc1", B = "aucc2";
const ca = (await login(A, "demo@agrosphere.com"))!, cb = (await login(B, "demo@agrosphere.com"))!;
const g = async (p: string) => (await req(B, "GET", p, { cookie: cb })).json;
const first = (j: any, ...keys: string[]) => { for (const k of keys) if (Array.isArray(j?.[k]) && j[k][0]) return j[k][0].id; if (Array.isArray(j) && j[0]) return j[0].id; return undefined; };
const ids: Record<string, string | undefined> = {
  product: first(await g("/api/dashboard/products?pageSize=1"), "products"),
  category: first(await g("/api/dashboard/categories"), "categories"),
  order: first(await g("/api/dashboard/orders?pageSize=1"), "orders"),
  bundle: first(await g("/api/dashboard/bundles"), "bundles"),
  discount: first(await g("/api/dashboard/discounts"), "discounts"),
  agent: first(await g("/api/dashboard/agents"), "agents", "officers", "listings"),
  caseStudy: first(await g("/api/dashboard/case-studies"), "caseStudies", "studies", "items"),
  customer: first(await g("/api/dashboard/customers"), "customers"),
  crop: first(await g("/api/dashboard/dosage-calculator/crops"), "crops"),
  doc: first(await g("/api/dashboard/ai/documents"), "documents"),
  staff: first(await g("/api/dashboard/staff"), "activeStaff"),
  review: first(await g("/api/dashboard/reviews"), "reviews"),
};
console.log(JSON.stringify(ids));
const tests: [string, string, string, string | undefined, unknown?][] = [
  ["GET", "product", "/api/dashboard/products/ID", ids.product], ["PATCH", "product", "/api/dashboard/products/ID", ids.product, { price: 1 }],
  ["PATCH", "product", "/api/dashboard/products/ID/restock", ids.product, { delta: 5 }], ["GET", "product", "/api/dashboard/products/ID/price-breaks", ids.product],
  ["PUT", "product", "/api/dashboard/products/ID/price-breaks", ids.product, { breaks: [{ minQty: 5, price: 1 }] }],
  ["GET", "product", "/api/dashboard/products/ID/reviews", ids.product],
  ["PATCH", "category", "/api/dashboard/categories/ID", ids.category, { name: "pwned-idor" }],
  ["GET", "order", "/api/dashboard/orders/ID", ids.order], ["POST", "order", "/api/dashboard/orders/ID/transition", ids.order, { status: "cancelled" }],
  ["POST", "order", "/api/dashboard/orders/ID/notes", ids.order, { body: "idor" }], ["POST", "order", "/api/dashboard/orders/ID/invoice", ids.order, {}],
  ["POST", "order", "/api/dashboard/orders/ID/refund", ids.order, { amount: 1, requestId: "idorreq000001" }],
  ["POST", "order", "/api/dashboard/orders/ID/resolve-oversold", ids.order, {}],
  ["PATCH", "bundle", "/api/dashboard/bundles/ID", ids.bundle, { name: "pwned-idor" }], ["PATCH", "discount", "/api/dashboard/discounts/ID", ids.discount, { active: false }],
  ["PATCH", "agent", "/api/dashboard/agents/ID", ids.agent, { name: "pwned-idor" }],
  ["GET", "caseStudy", "/api/dashboard/case-studies/ID", ids.caseStudy], ["POST", "caseStudy", "/api/dashboard/case-studies/ID/publish", ids.caseStudy, {}],
  ["GET", "customer", "/api/dashboard/customers/ID", ids.customer], ["PATCH", "customer", "/api/dashboard/customers/ID/block", ids.customer, { blocked: true }],
  ["GET", "customer", "/api/dashboard/customers/ID/ai-activity", ids.customer],
  ["PATCH", "crop", "/api/dashboard/dosage-calculator/crops/ID", ids.crop, { name: "pwned-idor" }],
  ["GET", "doc", "/api/dashboard/ai/documents/ID/download", ids.doc], ["POST", "doc", "/api/dashboard/ai/documents/ID/retry", ids.doc, {}], ["DELETE", "doc", "/api/dashboard/ai/documents/ID", ids.doc],
  ["PATCH", "staff", "/api/dashboard/staff/ID/role", ids.staff, { roles: ["order_manager"] }], ["DELETE", "staff", "/api/dashboard/staff/ID", ids.staff],
  ["DELETE", "discount", "/api/dashboard/discounts/ID", ids.discount], ["DELETE", "bundle", "/api/dashboard/bundles/ID", ids.bundle],
  ["DELETE", "category", "/api/dashboard/categories/ID", ids.category], ["DELETE", "product", "/api/dashboard/products/ID", ids.product],
];
let leaks = 0;
for (const [m, k, p, id, body] of tests) {
  if (!id) { console.log(`SKIP ${m} ${k} (no id)`); continue; }
  const r = await req(A, m, p.replace("ID", id), { cookie: ca, body });
  const bad = r.status < 300 || (r.status >= 500);
  if (bad) leaks++;
  console.log(`${bad ? "LEAK?" : "ok   "} ${m} ${p.replace("ID", "<B." + k + ">")} -> ${r.status} ${r.text.slice(0, 80).replace(/\s+/g, " ")}`);
}
// B state intact?
const pb = (await req(B, "GET", `/api/dashboard/products/${ids.product}`, { cookie: cb })); console.log("B product still exists:", pb.status);
console.log("potential leaks:", leaks);
