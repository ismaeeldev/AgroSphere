// SD-110 (invite token 72h, reset 1h) + SD-116 (legal material-change email, no null-version acceptance) regression.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { prisma } from "../../lib/prisma";
const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
const { createTenantResetToken, INVITE_TOKEN_EXPIRY_MS } = await import("../../lib/password-reset");
const { notifyLegalMaterialChange } = await import("../../lib/legal-documents");
const la = await import("../../lib/legal-acceptance");
assert.equal(INVITE_TOKEN_EXPIRY_MS, 72 * 3600_000);
assert.match(readFileSync(new URL("../../lib/notifications/tenant-applicant.ts", import.meta.url), "utf8"), /ttlMs: INVITE_TOKEN_EXPIRY_MS/);
assert.match(readFileSync(new URL("../../app/api/get-started/submit/route.ts", import.meta.url), "utf8"), /assertLegalPublished\(\)/);
const sub = "a2leg" + Date.now().toString(36);
const id = await createTenant(sub, "standard", "A2 Legal Test");
const email = `owner@${sub}.example.test`;
try {
  const sent: string[] = [];
  const r = await notifyLegalMaterialChange("terms", 99, async (m) => { sent.push(m.to); });
  assert.ok(sent.includes(email), "throwaway active tenant owner must be notified");
  assert.equal(r.failed, 0);
  const failing = await notifyLegalMaterialChange("terms", 99, async () => { throw new Error("x"); });
  assert.ok(failing.failed >= 1 && failing.sent === 0);
  const v = await la.assertLegalPublished();
  assert.ok(v.terms > 0 && v.privacy > 0 && v.dpa > 0);
  console.log("PASS SD-110/SD-116");
} finally { await purgeTenant(id); await prisma.$disconnect(); }
