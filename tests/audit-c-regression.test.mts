// Audit C regression (static): C-001 staff password policy (SD-220) and C-002 audit coverage (SD-219).
import fs from "node:fs";
let fails = 0;
const ok = (n: string, c: boolean) => { if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${n}`); };
const read = (p: string) => fs.readFileSync(p, "utf8");
const inv = read("app/api/dashboard/staff/accept-invite/route.ts");
ok("accept-invite min 12", /password: z\.string\(\)\.min\(12\)/.test(inv));
ok("accept-invite runs checkNewPasswordPolicy", inv.includes("checkNewPasswordPolicy(password, invite.email)"));
const pw = read("app/api/dashboard/account/password/route.ts");
ok("staff password change min 12", /newPassword: z\.string\(\)\.min\(12\)/.test(pw));
ok("staff password change runs policy", pw.includes("checkNewPasswordPolicy("));
const need: [string, string][] = [
  ["app/api/dashboard/products/[id]/restock/route.ts", "PRODUCT_STOCK_ADJUSTED"],
  ["app/api/dashboard/categories/route.ts", "CATEGORY_CREATED"],
  ["app/api/dashboard/categories/[id]/route.ts", "CATEGORY_UPDATED"],
  ["app/api/dashboard/categories/[id]/route.ts", "CATEGORY_DELETED"],
  ["app/api/dashboard/products/[id]/reviews/[reviewId]/route.ts", "REVIEW_MODERATED"],
  ["app/api/dashboard/products/[id]/reviews/[reviewId]/route.ts", "REVIEW_DELETED"],
  ["app/api/dashboard/products/[id]/reviews/[reviewId]/respond/route.ts", "REVIEW_RESPONDED"],
  ["app/api/dashboard/ai/documents/route.ts", "AI_DOCUMENT_UPLOADED"],
  ["app/api/dashboard/ai/documents/[id]/route.ts", "AI_DOCUMENT_DELETED"],
  ["app/api/dashboard/ai/documents/[id]/retry/route.ts", "AI_DOCUMENT_RETRIED"],
];
for (const [f, a] of need) ok(`${a} written in ${f}`, read(f).includes(`AUDIT_ACTIONS.${a}`));
const labels = read("lib/audit/action-labels.ts");
for (const v of ["product_stock_adjusted", "category_created", "category_updated", "category_deleted", "review_moderated", "review_deleted", "review_responded", "ai_document_uploaded", "ai_document_deleted", "ai_document_retried"]) ok(`label+visibility for ${v}`, (labels.match(new RegExp(`${v}:`, "g")) ?? []).length >= 2);
if (fails) { console.error(`${fails} failed`); process.exit(1); }
console.log("audit-c regression: all passed");
