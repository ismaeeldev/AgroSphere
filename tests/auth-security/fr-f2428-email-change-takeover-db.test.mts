// F-2428: a confirmed account-email change returns the previous address (for the notice) and signs out every session (sessionVersion + 1).
// Real DB, throwaway tenant.
import { test } from "node:test";
import assert from "node:assert/strict";
import { seedTenant, purgeAll as purgeTenant } from "../helpers/audit-a.mts";

test("confirming an email change reports the old address and bumps sessionVersion", async () => {
  const { withTenantContext } = await import("../../lib/auth-db");
  const { hashToken } = await import("../../lib/password-reset");
  const { consumeEmailChangeToken } = await import("../../lib/profile/email-change");
  const fx = await seedTenant("standard", [10], [100]);
  try {
    const before = await withTenantContext(fx.T, (tx) => tx.user.findUniqueOrThrow({ where: { id: fx.c1 }, select: { email: true, sessionVersion: true } }));
    const raw = `f2428-${fx.T}-${Math.random().toString(36).slice(2)}`;
    const newEmail = `new-${fx.T.slice(-6)}@example.test`;
    await withTenantContext(fx.T, (tx) =>
      tx.emailVerificationToken.create({
        data: { tenantId: fx.T, userId: fx.c1, token: hashToken(raw), purpose: "email_change", newEmail, expiresAt: new Date(Date.now() + 3_600_000) } as never,
      })
    );
    const r = await consumeEmailChangeToken(fx.T, raw);
    assert.equal(r.ok, true, JSON.stringify(r));
    if (!r.ok) return;
    assert.equal(r.oldEmail, before.email, "the previous address is returned for the notice");
    assert.equal(r.newEmail, newEmail);
    const after = await withTenantContext(fx.T, (tx) => tx.user.findUniqueOrThrow({ where: { id: fx.c1 }, select: { email: true, sessionVersion: true } }));
    assert.equal(after.email, newEmail);
    assert.equal(after.sessionVersion, before.sessionVersion + 1, "existing sessions are signed out");
  } finally {
    await purgeTenant(fx.T);
  }
});
