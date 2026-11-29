import { req, login } from "./audit-c-lib.mts";
const c = (await login("aucc1", "demo@agrosphere.com"))!;
const o = await req("aucc1", "GET", "/api/dashboard/orders?pageSize=100", { cookie: c }); console.log(Object.keys(o.json), o.json.total, o.json.nextCursor, o.json.page, o.json.pageSize);
const e = await req("aucc1", "GET", "/api/dashboard/orders/export", { cookie: c }); console.log(e.headers["content-type"], e.headers["content-disposition"]); console.log(e.text.slice(0, 1500));
