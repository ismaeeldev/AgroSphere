import { req, login } from "./audit-c-lib.mts";
const S = "aucc1"; const c = (await login(S, "demo@agrosphere.com"))!;
const g = (await req(S, "GET", "/api/dashboard/products/dm_aucc1_bprd_agr-ins-001", { cookie: c })).json; const P = g.product ?? g;
let r = await req(S, "PATCH", `/api/dashboard/products/${P.id}`, { cookie: c, body: { name: '=HYPERLINK("http://evil.example","x")', description: P.description, price: P.price, stock: P.stock, categoryId: P.categoryId, images: P.images, currency: P.currency, regulatoryClass: P.regulatoryClass ?? "general_use" } }); console.log("patch", r.status, r.text.slice(0, 300));
r = await req(S, "GET", "/api/dashboard/products/export", { cookie: c }); console.log(r.text.split("\r\n").filter((l) => /HYPERLINK/.test(l)).map((l) => l.slice(0, 120)).join("\n"));
r = await req(S, "GET", "/api/dashboard/orders/export?view=all", { cookie: c }); console.log("orders export lines", r.text.split("\r\n").length - 2);
// restore
await req(S, "PATCH", `/api/dashboard/products/${P.id}`, { cookie: c, body: { name: P.name, description: P.description, price: P.price, stock: P.stock, categoryId: P.categoryId, images: P.images, currency: P.currency, regulatoryClass: P.regulatoryClass ?? "general_use" } });
// audit row check
const a = (await req(S, "GET", "/api/dashboard/audit?limit=8", { cookie: c })).json; console.log(JSON.stringify((a.rows ?? a.entries ?? a).slice?.(0, 8).map((x: any) => [x.action, x.actorName ?? x.actorNameSnapshot])));
