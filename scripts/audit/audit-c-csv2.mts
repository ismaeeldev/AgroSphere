import { req, login } from "./audit-c-lib.mts";
const db = await import("../../lib/product-import/db");
const { processNextBatch, realDeps } = await import("../../lib/product-import/engine");
const { prisma } = await import("../../lib/prisma");
const S = "aucc1";
const t = (await prisma.tenant.findUnique({ where: { subdomain: S }, select: { id: true } }))!;
const c = (await login(S, "demo@agrosphere.com"))!;
const cur = (await req(S, "GET", "/api/dashboard/products/import", { cookie: c })).json.job;
console.log("job", cur?.id, cur?.status);
const mapping = { name: 0, description: 1, price: 2, currency: 3, category: 4, stock: 5, sku: 6, roleTag: 7, isActive: 8, regulatoryClass: 9, labelDocumentUrl: 10, requiresApplicatorCredential: 11, imageUrls: 12 };
const q = await db.queueJob(t.id, cur.id, mapping as any, { id: "audit-c", name: "audit-c" }); console.log("queued", !!q);
for (let i = 0; i < 5; i++) { const r = await processNextBatch(t.id, cur.id, realDeps()); console.log("batch", JSON.stringify(r)); if (r.done) break; }
let r = await req(S, "GET", `/api/dashboard/products/import/${cur.id}`, { cookie: c }); console.log(JSON.stringify(r.json.job).slice(0, 300));
r = await req(S, "GET", `/api/dashboard/products/import/${cur.id}/rejected`, { cookie: c }); console.log("rejected csv:\n" + r.text.slice(0, 1200));
r = await req(S, "GET", "/api/dashboard/products/export", { cookie: c }); console.log("export rows:\n" + r.text.split("\r\n").filter((l) => /AUDC|HYPERLINK|cmd\|/.test(l)).map((l) => l.slice(0, 160)).join("\n"));
const pr = await prisma.product.findMany({ where: { tenantId: t.id, sku: { startsWith: "AUDC" } }, select: { name: true, price: true, stock: true, sku: true } }); console.log(JSON.stringify(pr));
await prisma.$disconnect();
