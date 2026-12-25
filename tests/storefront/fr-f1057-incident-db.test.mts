// F-1057: a product-incident report goes through the real storefront route, is stored with product and lot, and is findable by staff.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIncidentMessage, isIncidentSubject, INCIDENT_PREFIX } from "../../lib/support-inbox/incident";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
test("message builder", () => {
  const m = buildIncidentMessage({ product: "  Neem\nOil 1L ", lot: "LOT-114", message: "Leaves burnt after one spray" });
  assert.equal(m.subject, `${INCIDENT_PREFIX} Neem Oil 1L`);
  assert.ok(m.body.startsWith("Product: Neem Oil 1L\nLot / batch number: LOT-114\n\nLeaves burnt"));
  assert.ok(isIncidentSubject(m.subject) && !isIncidentSubject("Enquiry from Jo"));
  const empty = buildIncidentMessage({ product: "", lot: undefined, message: "x" });
  assert.ok(empty.subject.includes("product problem") && empty.body.includes("(not given)"));
  assert.equal(buildIncidentMessage({ product: "p".repeat(500), lot: "", message: "x" }).subject.length <= 150, true);
});
test("real route stores it", async () => {
  const { NextRequest } = await import("next/server");
  const { withTenantContext } = await import("../../lib/auth-db");
  const route = await import("../../app/api/storefront/contact-messages/route");
  const run = Date.now().toString(36);
  const sub = `f1057-${run}`;
  const T = await createTenant(sub, "standard", `F1057 ${run}`);
  try {
    const built = buildIncidentMessage({ product: "Neem Oil", lot: "LOT-9", message: "Crop damage after use" });
    const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
    const res = await route.POST(new NextRequest(`http://${sub}.${root}/api/storefront/contact-messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tenant-subdomain": sub, origin: `http://${sub}.${root}`, host: `${sub}.${root}`, "x-forwarded-for": "198.51.100.7" },
      body: JSON.stringify({ name: "Jo Farmer", email: "jo@f1057.invalid", subject: built.subject, body: built.body }),
    }) as never);
    assert.equal(res.status, 201, await res.clone().text());
    const rows = await withTenantContext(T, (tx) => tx.customerMessage.findMany({ where: { tenantId: T } }));
    assert.equal(rows.length, 1);
    assert.ok(rows[0].subject.startsWith(INCIDENT_PREFIX) && rows[0].body.includes("LOT-9"));
  } finally { await purgeTenant(T).catch(() => undefined); }
});
