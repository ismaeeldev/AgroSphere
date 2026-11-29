import { req, login } from "./audit-c-lib.mts";
const S = "aucc1";
const c = (await login(S, "demo@agrosphere.com"))!;
const cats = (await req(S, "GET", "/api/dashboard/categories", { cookie: c })).json.categories;
const cat = cats[0].name;
const desc = "Premium test product description with enough words to pass the twenty word minimum requirement for creation by importing this csv row today.";
const rows = [
  ["name", "description", "price", "currency", "category", "stock", "sku", "roleTag", "isActive", "regulatoryClass", "labelDocumentUrl", "requiresApplicatorCredential", "imageUrls"],
  ['=HYPERLINK("http://evil.example/x","click")', desc, "10.00", "USD", cat, "5", "AUDC-F1", "", "true", "general_use", "", "false", ""],
  ["Audit Plain Product", desc, "12.345", "USD", cat, "5", "AUDC-P2", "", "true", "general_use", "", "false", ""],
  ["Audit Dup SKU", desc, "9.00", "USD", cat, "5", "AGR-INS-001", "", "true", "general_use", "", "false", ""],
  ["Audit Neg Price", desc, "-5", "USD", cat, "5", "AUDC-N4", "", "true", "general_use", "", "false", ""],
  ["+cmd|' /C calc'!A0", desc, "3", "USD", cat, "-2", "AUDC-N5", "", "true", "general_use", "", "false", ""],
  ["Audit Unknown Cat", desc, "3", "USD", "NoSuchCategoryXYZ", "1", "AUDC-N6", "", "true", "general_use", "", "false", ""],
];
const csv = rows.map((r) => r.map((x) => `"${x.replace(/"/g, '""')}"`).join(",")).join("\r\n") + "\r\n";
let r = await req(S, "POST", "/api/dashboard/products/import", { cookie: c, raw: csv, ctype: "text/csv" });
console.log("upload", r.status, r.text.slice(0, 500));
const job = r.json?.job; if (!job) process.exit(0);
const mapping = r.json.suggestedMapping ?? job.suggestedMapping ?? job.mapping;
console.log("mapping", JSON.stringify(mapping));
r = await req(S, "POST", `/api/dashboard/products/import/${job.id}/start`, { cookie: c, body: { mapping } }); console.log("start", r.status, r.text.slice(0, 200));
for (let i = 0; i < 20; i++) { await new Promise((z) => setTimeout(z, 6000)); r = await req(S, "GET", `/api/dashboard/products/import/${job.id}`, { cookie: c }); const j = r.json?.job; console.log("poll", j?.status, j?.importedRows, j?.failedRows, j?.processedRows); if (j && ["completed", "failed"].includes(j.status)) break; }
r = await req(S, "GET", `/api/dashboard/products/import/${job.id}/rejected`, { cookie: c }); console.log("rejected csv:\n" + r.text.slice(0, 900));
r = await req(S, "GET", "/api/dashboard/products/export", { cookie: c }); const lines = r.text.split("\r\n").filter((l) => /AUDC|HYPERLINK|cmd\|/.test(l)); console.log("export rows:\n" + lines.join("\n"));
