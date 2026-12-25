import { req, login } from "./audit-c-lib.mts";
const c = (await login("aucc1", "demo@agrosphere.com"))!;
const j = (await req("aucc1", "GET", "/api/dashboard/products/import", { cookie: c })).json.job; console.log(j?.id, j?.status);
const r = await req("aucc1", "POST", `/api/dashboard/products/import/${j.id}/start`, { cookie: c, body: { mapping: { name:0,description:1,price:2,currency:3,category:4,stock:5,sku:6,roleTag:7,isActive:8,regulatoryClass:9,labelDocumentUrl:10,requiresApplicatorCredential:11,imageUrls:12 } } }); console.log(r.status, r.text.slice(0,150));
