// F-440: owner-only, audited, rate-limited full-data export that never includes credentials, linked from the billing page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("export route and builder are safe and wired", () => {
  const r = read("../../app/api/dashboard/settings/data-export/route.ts");
  assert.ok(r.includes('["tenant_owner"]') && r.includes("limit(") && r.includes("TENANT_DATA_EXPORTED") && r.includes("private, no-store"));
  const b = read("../../lib/tenant-data-export.ts");
  assert.ok(b.includes("withTenantContext") && b.includes("EXPORT_ROW_CAP") && b.includes("truncated"));
  assert.ok(/tx\.user\.findMany\([^)]*select: \{ id: true, name: true, email: true, createdAt: true \}/.test(b), "customers: no credential columns");
  for (const k of ["products", "customers", "orders", "creditNotes", "discounts"]) assert.ok(b.includes(k));
  assert.ok(read("../../app/(dashboard)/dashboard/billing/page.tsx").includes("/api/dashboard/settings/data-export"));
});
