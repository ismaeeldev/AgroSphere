// F-014/F-017: the pricing page says it is an application reviewed by people, and how tax works on the subscription price.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const p = readFileSync(new URL("../../app/(marketing)/pricing/page.tsx", import.meta.url), "utf8");
test("copy", () => {
  assert.ok(p.includes("Apply for {plan.name}") && !p.includes("Choose {plan.name}"));
  assert.ok(p.includes("Apply to start selling") && !p.includes("Start selling this week"));
  assert.ok(p.includes("usually within 5 business days") && p.includes("nothing is charged to apply"));
  assert.ok(p.includes("Any sales tax or VAT that applies to your subscription is added on your invoice."));
});
