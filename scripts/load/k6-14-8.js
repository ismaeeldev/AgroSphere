// Module 14.8 k6 plan (run against STAGING only; k6 binary is external, not an npm dependency).
// Usage: k6 run -e BASE=https://staging-tenant.example -e SCENARIO=storefront scripts/load/k6-14-8.js
import http from "k6/http";
import { check, sleep } from "k6";
const BASE = __ENV.BASE, S = __ENV.SCENARIO || "storefront";
const sc = {
  storefront: { executor: "constant-vus", vus: 500, duration: "5m" },
  dashboard: { executor: "constant-vus", vus: 50, duration: "5m" },
  platform: { executor: "constant-vus", vus: 100, duration: "5m" },
  spike: { executor: "constant-vus", vus: 250, duration: "30m" },
};
export const options = {
  scenarios: { main: sc[S] },
  thresholds: { "http_req_duration{surface:catalog}": ["p(95)<300"], "http_req_duration{surface:checkout}": ["p(95)<1500"], "http_req_duration{surface:dashboard}": ["p(95)<400"], "http_req_duration{surface:diagnose}": ["p(95)<6000"] },
};
const pages = ["/products", "/products/sample", "/cart"];
export default function () {
  const ip = `10.${__VU % 255}.${__ITER % 255}.${(__VU * 7) % 255}`; // diverse origins (SRS 5.6 edge vs Redis cost-cap)
  const h = { headers: { "X-Forwarded-For": ip } };
  if (S === "spike") { const r = http.post(`${BASE}/api/chat`, JSON.stringify({ message: "leaf spots on maize" }), { ...h, tags: { surface: "chat" } }); check(r, { ok: (x) => x.status < 500 }); }
  else { const r = http.get(BASE + pages[Math.floor(Math.random() * pages.length)], { ...h, tags: { surface: "catalog" } }); check(r, { ok: (x) => x.status < 500 }); }
  sleep(1);
}
