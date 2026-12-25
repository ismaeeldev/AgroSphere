import { req, login } from "./audit-c-lib.mts";
const c = await login("aucc1", "demo@agrosphere.com");
console.log(!!c);
if (c) { const r = await req("aucc1", "GET", "/api/dashboard/products?pageSize=3", { cookie: c }); console.log(r.status, r.text.slice(0, 400)); }
