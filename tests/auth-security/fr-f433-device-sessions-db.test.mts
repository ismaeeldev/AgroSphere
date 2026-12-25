// F-433: device label / IP masking, and the per-user session list flags the current device without leaking tokens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deviceLabelFromUserAgent, maskIp } from "../../lib/auth/device-info";
test("device label and ip masking", () => {
  assert.equal(deviceLabelFromUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36 Edg/120"), "Edge on Windows");
  assert.equal(deviceLabelFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17 Mobile Safari/604"), "Safari on iOS");
  assert.equal(deviceLabelFromUserAgent(null), "Unknown device");
  assert.equal(maskIp("203.0.113.77"), "203.0.113.0");
  assert.equal(maskIp("2001:db8:1:2:3:4:5:6"), "2001:db8:1::");
  assert.equal(maskIp("unknown"), null);
});
test("listDeviceSessions returns only the user's live sessions and flags current", async () => {
  const { createTenant, purgeTenant } = await import("../helpers/r12i.mts");
  const { prisma } = await import("../../lib/prisma");
  const { listDeviceSessions } = await import("../../lib/auth/device-sessions");
  const { withTenantContext } = await import("../../lib/auth-db");
  const run = Date.now().toString(36);
  const t = await createTenant(`f433-${run}`, "standard", `F433 ${run}`);
  try {
    const u = await withTenantContext(t, (tx) => tx.user.create({ data: { tenantId: t, email: `u-${run}@f433.invalid`, name: "U", roles: ["tenant_owner"], passwordHash: "x" }, select: { id: true } }));
    const future = new Date(Date.now() + 3_600_000);
    await prisma.session.create({ data: { sessionToken: `h1-${run}`, userId: u.id, expires: future, deviceLabel: "Chrome on Windows", ipMasked: "1.2.3.0", lastSeenAt: new Date() } });
    await prisma.session.create({ data: { sessionToken: `h2-${run}`, userId: u.id, expires: future } });
    await prisma.session.create({ data: { sessionToken: `h3-${run}`, userId: u.id, expires: new Date(Date.now() - 1000) } });
    const rows = await listDeviceSessions(t, u.id, `h1-${run}`);
    assert.equal(rows.length, 2);
    assert.equal(rows.find((r) => r.current)?.deviceLabel, "Chrome on Windows");
    assert.equal(rows.find((r) => !r.current)?.deviceLabel, "Unknown device");
    assert.ok(!JSON.stringify(rows).includes("h1-"));
  } finally {
    await purgeTenant(t).catch(() => 0);
  }
});
