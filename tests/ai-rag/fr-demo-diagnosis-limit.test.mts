// Demo store diagnosis rules: pure detection + wiring (route order, provision wipe). Fast, no DB.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isDemoTenantSubdomain } from "../../lib/diagnosis/demo-limit.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("only the demo subdomain is the demo store", () => {
  assert.equal(isDemoTenantSubdomain("demo"), true);
  for (const s of ["acme", "demo2", "Demo", "", null, undefined]) assert.equal(isDemoTenantSubdomain(s as string), false);
});

test("route: demo needs a signed-in customer, then claims the scan before running; real tenants skip it", () => {
  const r = read("app/api/diagnose/route.ts");
  assert.match(r, /if \(isDemoTenantSubdomain\(resolved\.subdomain\)\)/);
  const iAnon = r.indexOf('"sign_in_required"'), iClaim = r.indexOf("claimDemoScan(resolved"), iRun = r.indexOf("runDiagnosis(");
  assert.ok(iAnon > 0 && iAnon < iClaim && iClaim < iRun);
  assert.match(r, /401, "sign_in_required"/);
  assert.match(r, /403, "demo_scan_used"/);
});

test("provision: the used-scan record is wiped before users and demo keeps diagnosis on", () => {
  const p = read("lib/demo/provision.ts");
  assert.ok(p.indexOf("demoDiagnosisUse.deleteMany") > 0 && p.indexOf("demoDiagnosisUse.deleteMany") < p.indexOf("tx.user.deleteMany"));
  assert.match(p, /diagnosisEnabled: true/);
});

test("migration has FORCE RLS and the unique claim", () => {
  const m = read("prisma/migrations/20261205000100_demo_diagnosis_use/migration.sql");
  assert.match(m, /FORCE ROW LEVEL SECURITY/);
  assert.match(m, /UNIQUE INDEX "DemoDiagnosisUse_tenantId_userId_key"/);
});
