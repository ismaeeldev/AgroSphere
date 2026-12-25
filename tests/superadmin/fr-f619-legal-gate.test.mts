// F-124 / F-619: owner legal-acceptance gate decision.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decideLegalGate, LEGAL_GRACE_DAYS } from "../../lib/legal-gate";
const day = 86_400_000;
const now = new Date("2026-06-30T00:00:00Z");
const v = (t: number | null, p: number | null, d: number | null) => ({ terms: t, privacy: p, dpa: d });
const pub = (days: number) => { const d = new Date(now.getTime() - days * day); return { terms: d, privacy: d, dpa: d }; };
const old = new Date("2025-01-01T00:00:00Z");
test("gate", () => {
  // up to date
  assert.equal(decideLegalGate({ current: v(2, 1, 1), accepted: v(2, 1, 1), publishedAt: pub(60), tenantCreatedAt: old, now }).needsAcceptance, false);
  // newer version, inside grace: banner only
  const inGrace = decideLegalGate({ current: v(3, 1, 1), accepted: v(2, 1, 1), publishedAt: pub(3), tenantCreatedAt: old, now });
  assert.deepEqual([inGrace.needsAcceptance, inGrace.blocking, inGrace.behind], [true, false, ["terms"]]);
  // newer version, past grace: blocking
  assert.equal(decideLegalGate({ current: v(3, 1, 1), accepted: v(2, 1, 1), publishedAt: pub(LEGAL_GRACE_DAYS + 1), tenantCreatedAt: old, now }).blocking, true);
  // manual tenant, never accepted, long-standing: blocking
  const manual = decideLegalGate({ current: v(1, 1, 1), accepted: null, publishedAt: pub(100), tenantCreatedAt: old, now });
  assert.deepEqual([manual.needsAcceptance, manual.blocking, manual.behind.length], [true, true, 3]);
  // brand-new tenant created today gets the full grace even though the documents are old
  assert.equal(decideLegalGate({ current: v(1, 1, 1), accepted: null, publishedAt: pub(100), tenantCreatedAt: new Date(now.getTime() - day), now }).blocking, false);
  // nothing published: nothing to accept
  assert.equal(decideLegalGate({ current: v(null, null, null), accepted: null, publishedAt: { terms: null, privacy: null, dpa: null }, tenantCreatedAt: old, now }).needsAcceptance, false);
});
test("wiring", () => {
  const layout = readFileSync(new URL("../../app/(dashboard)/layout.tsx", import.meta.url), "utf8");
  assert.ok(layout.includes("loadLegalGate") && layout.includes("redirect(\"/dashboard/accept-terms\")") && layout.includes("!brand?.isDemo") && layout.includes("isImpersonation"));
  const api = readFileSync(new URL("../../app/api/dashboard/legal/accept/route.ts", import.meta.url), "utf8");
  assert.ok(api.includes("tenant_owner") && api.includes("isImpersonation") && api.includes("withCsrfCheck"));
});
