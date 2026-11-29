import { req, login } from "./audit-c-lib.mts";
const S = "aucc1";
const c = (await login(S, "demo@agrosphere.com"))!;
const o = (await req(S, "GET", "/api/dashboard/orders?view=all&pageSize=100", { cookie: c })).json;
const orders = o.orders; console.log("orders", orders.length, Object.keys(orders[0]).join(","));
const REV = ["payment_confirmed", "payment_confirmed_oversold", "processing", "shipped", "delivered"];
const now = Date.now();
for (const range of ["7d", "30d", "90d", "ytd"]) {
  const f = (await req(S, "GET", `/api/dashboard/finance/overview?range=${range}`, { cookie: c })).json;
  if (!f.summary) { console.log(range, JSON.stringify(f).slice(0, 200)); continue; }
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  const start = range === "ytd" ? Date.UTC(new Date().getUTCFullYear(), 0, 1) : (Math.floor(now / 864e5) + 1 - days) * 864e5; // UTC tenant tz assumed
  const inR = orders.filter((x: any) => { const t = Date.parse(x.createdAt); return t >= start && t < (Math.floor(now / 864e5) + 1) * 864e5; });
  const rev = inR.filter((x: any) => REV.includes(x.status) || (x.status === "disputed" && x.disputeOutcome === "won"));
  const revenue = rev.reduce((s: number, x: any) => s + x.total - (x.refundedAmount ?? 0), 0);
  const cnt = rev.length; const aov = cnt ? revenue / cnt : 0;
  const refunded = inR.reduce((s: number, x: any) => s + (x.refundedAmount ?? 0), 0);
  const sm = f.summary;
  const seriesSum = f.series.reduce((s: number, p: any) => s + p.revenue, 0);
  const ok = (a: number, b: number) => Math.abs(a - b) < 0.011;
  console.log(range, `API rev=${sm.revenue} orders=${sm.orderCount} aov=${sm.averageOrderValue} refunded=${sm.refundedAmount}/${sm.refundedCount} fees=${sm.stripeFees} net=${sm.netToYou} seriesSum=${seriesSum.toFixed(2)} || JS rev=${revenue.toFixed(2)} cnt=${cnt} aov=${aov.toFixed(2)} refunded=${refunded.toFixed(2)}`, ok(sm.revenue, revenue) && sm.orderCount === cnt && ok(seriesSum, sm.revenue) ? "MATCH" : "DIFF");
}
console.log("statuses:", JSON.stringify(orders.reduce((m: any, x: any) => (m[x.status] = (m[x.status] ?? 0) + 1, m), {})));
