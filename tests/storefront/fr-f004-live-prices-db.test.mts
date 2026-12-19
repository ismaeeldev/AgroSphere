// F-004: the hero, the structured-data offers and the signup wizard cards read the live Plan table, the same source as the pricing page.
// Read-only DB check (no Plan row is modified): every displayed price equals Plan.listPrice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { prisma } = await import("../../lib/prisma");
const { getLivePlanSummary } = await import("../../lib/billing/live-plans");
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("live summary equals Plan.listPrice", async () => {
  const rows = await prisma.plan.findMany({ select: { tier: true, listPrice: true } });
  const live = await getLivePlanSummary();
  assert.ok(rows.length > 0);
  for (const r of rows) assert.equal(live.find((p) => p.tier === r.tier)!.price, Number(r.listPrice));
  await prisma.$disconnect();
});
test("hero, layout JSON-LD and wizard use the live summary, not the static one", () => {
  assert.ok(read("../../components/marketing/Hero.tsx").includes("await getLivePlanSummary()") && !read("../../components/marketing/Hero.tsx").includes("getPlanSummary()"));
  const l = read("../../app/(marketing)/layout.tsx");
  assert.ok(l.includes("await getLivePlanSummary()") && !l.includes("getPlanSummary()"));
  assert.ok(read("../../app/(marketing)/get-started/page.tsx").includes("plans={await getLivePlanSummary()}"));
  assert.ok(read("../../components/marketing/SignupWizard.tsx").includes("livePlans ?? getPlanSummary()"));
});
