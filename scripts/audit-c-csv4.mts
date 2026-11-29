import { req, login } from "./audit-c-lib.mts";
const S = "aucc1"; const c = (await login(S, "demo@agrosphere.com"))!;
const cat = (await req(S, "GET", "/api/dashboard/categories", { cookie: c })).json.categories[0].name;
const desc = "Premium test product description with enough words to pass the twenty word minimum requirement for creation by importing this csv row today.";
const img = "https://res.cloudinary.com/demo/image/upload/sample.jpg";
const H = ["name","description","price","currency","category","stock","sku","roleTag","isActive","regulatoryClass","labelDocumentUrl","requiresApplicatorCredential","imageUrls"];
const row = (n: string, p: string, sku: string, st = "5") => [n, desc, p, "USD", cat, st, sku, "", "true", "general_use", "", "false", img];
const rows = [H, row('=HYPERLINK("http://evil.example","x")', "10.00", "AUDC-F1"), row("Audit Plain", "12.50", "AUDC-P2"), row("Audit Dup SKU", "9.00", "AGR-INS-001"), row("Audit Neg", "-5", "AUDC-N4"), row("Audit NegStock", "3", "AUDC-N5", "-2")];
const csv = rows.map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(",")).join("\r\n") + "\r\n";
let r = await req(S, "POST", "/api/dashboard/products/import", { cookie: c, raw: csv, ctype: "text/csv" }); const job = r.json.job; console.log("upload", r.status);
r = await req(S, "POST", `/api/dashboard/products/import/${job.id}/start`, { cookie: c, body: { mapping: r.json.suggestedMapping ?? job.suggestedMapping ?? { name:0,description:1,price:2,currency:3,category:4,stock:5,sku:6,roleTag:7,isActive:8,regulatoryClass:9,labelDocumentUrl:10,requiresApplicatorCredential:11,imageUrls:12 } } }); console.log("start", r.status, r.text.slice(0, 120));
for (let i = 0; i < 30; i++) { await new Promise((z) => setTimeout(z, 6000)); const j = (await req(S, "GET", `/api/dashboard/products/import/${job.id}`, { cookie: c })).json?.job; console.log("poll", j?.status, "imp", j?.importedCount, "fail", j?.failedCount); if (j && ["completed", "failed"].includes(j.status)) break; }
console.log("rejected:\n" + (await req(S, "GET", `/api/dashboard/products/import/${job.id}/rejected`, { cookie: c })).text.split("\r\n").map((l) => l.slice(0, 70) + " ... " + l.slice(-110)).join("\n"));
console.log("export:\n" + (await req(S, "GET", "/api/dashboard/products/export", { cookie: c })).text.split("\r\n").filter((l) => /AUDC|HYPERLINK/.test(l)).map((l) => l.slice(0, 90)).join("\n"));
const dup = (await req(S, "GET", "/api/dashboard/products?search=AGR-INS-001", { cookie: c })).json; console.log("existing AgriShield price intact:", dup.products?.[0]?.price);
