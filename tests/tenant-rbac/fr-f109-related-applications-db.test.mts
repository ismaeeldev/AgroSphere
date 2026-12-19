// F-109 / F-712: an application shows earlier ones with the same registration number or owner email.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";
import { matchRelated, normRegistration } from "../../lib/tenant-related-applications";
test("pure matching", () => {
  assert.equal(normRegistration(" reg-12/34 "), "REG1234");
  assert.deepEqual(matchRelated({ registration: "REG1234", email: "a@x.com" }, { registration: "REG1234", email: "b@x.com" }), ["registration number"]);
  assert.deepEqual(matchRelated({ registration: "REG1234", email: "a@x.com" }, { registration: "OTHER99", email: "a@x.com" }), ["owner email"]);
  assert.deepEqual(matchRelated({ registration: "AB", email: "" }, { registration: "AB", email: "" }), [], "too-short registration numbers and empty emails never match");
});
test("DB lookup", async () => {
  const { prisma } = await import("../../lib/prisma");
  const { findRelatedApplications } = await import("../../lib/tenant-related-applications");
  const run = Date.now().toString(36);
  const ids: string[] = [];
  try {
    const a = await createTenant(`f109a-${run}`, "standard", `F109 A ${run}`); ids.push(a);
    const b = await createTenant(`f109b-${run}`, "standard", `F109 B ${run}`); ids.push(b);
    const reg = `ZZ-${run.toUpperCase()}-77`;
    await prisma.tenant.update({ where: { id: a }, data: { status: "rejected", rejectionReason: "registry mismatch", businessRegistrationNumber: reg, ownerEmail: `a-${run}@f109.invalid` } });
    await prisma.tenant.update({ where: { id: b }, data: { status: "pending", businessRegistrationNumber: reg.toLowerCase().replace(/-/g, " "), ownerEmail: `b-${run}@f109.invalid` } });
    const rel = await findRelatedApplications(b);
    const hit = rel.find((r) => r.id === a);
    assert.ok(hit, "the earlier application is listed");
    assert.deepEqual(hit!.matchedOn, ["registration number"]);
    assert.equal(hit!.rejectionReason, "registry mismatch");
    assert.ok(!rel.some((r) => r.id === b), "never lists itself");
  } finally { for (const id of ids) await purgeTenant(id).catch(() => undefined); }
});
