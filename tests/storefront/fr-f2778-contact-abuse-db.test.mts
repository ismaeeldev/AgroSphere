// F-2778: the storefront contact form ignores bots (honeypot), limits one sender address per hour, and the saved message is what staff see.
// Throwaway tenant, real route, purged after. Run: npx tsx --env-file=.env.local --test --test-force-exit tests/storefront/fr-f2778-contact-abuse-db.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

test("F-2778: honeypot drops bot submissions; per-address limit stops floods from one sender", async () => {
  const { NextRequest } = await import("next/server");
  const { withTenantContext } = await import("../../lib/auth-db");
  const route = await import("../../app/api/storefront/contact-messages/route");
  const run = Date.now().toString(36);
  const sub = `f2778-${run}`;
  const T = await createTenant(sub, "standard", `F2778 ${run}`);
  const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
  const send = (body: Record<string, unknown>) =>
    route.POST(
      new NextRequest(`http://${sub}.${root}/api/storefront/contact-messages`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-tenant-subdomain": sub, origin: `http://${sub}.${root}`, host: `${sub}.${root}`, "x-forwarded-for": "198.51.100.42" },
        body: JSON.stringify({ name: "Jo Farmer", email: "jo@f2778.invalid", subject: "Question about delivery", body: "When will my order ship?", ...body }),
      }) as never
    );
  try {
    const bot = await send({ website: "http://spam.example" });
    assert.equal(bot.status, 201, "bots get the same answer as people");
    let rows = await withTenantContext(T, (tx) => tx.customerMessage.findMany({ where: { tenantId: T } }));
    assert.equal(rows.length, 0, "a honeypot submission stores nothing");

    for (let i = 0; i < 3; i++) {
      const r = await send({});
      assert.equal(r.status, 201, `message ${i + 1} from one address is accepted`);
    }
    const fourth = await send({});
    assert.equal(fourth.status, 429, "the fourth message from the same address within an hour is refused");
    rows = await withTenantContext(T, (tx) => tx.customerMessage.findMany({ where: { tenantId: T } }));
    assert.equal(rows.length, 3, "only the accepted messages are stored");
  } finally {
    await purgeTenant(T).catch(() => undefined);
  }
});
