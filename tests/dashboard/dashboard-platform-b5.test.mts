// PLATFORM batch 5: icon fallback, billing usage rows, transfer-ownership on the Field kit, case-study DOM order.
// Run: npx tsx tests/dashboard/dashboard-platform-b5.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Coffee, Flower, Users, Shapes, Sprout } from "lucide-react";
import { getCategoryIconComponent } from "../../components/dashboard/categories/category-icon-map";
import { usageRows } from "../../components/dashboard/billing/PlanUsageCard";
const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("category icon fallback", () => {
  it("renders seed keys as their own glyph and unknown keys as a neutral glyph, never HelpCircle", () => {
    assert.equal(getCategoryIconComponent("Coffee"), Coffee);
    assert.equal(getCategoryIconComponent("Flower"), Flower);
    assert.equal(getCategoryIconComponent("Users"), Users);
    assert.equal(getCategoryIconComponent("Sprout"), Sprout);
    assert.equal(getCategoryIconComponent("NopeIcon"), Shapes);
    assert.equal(getCategoryIconComponent(null), Shapes);
    assert.doesNotMatch(src("components/dashboard/categories/category-icon-map.ts"), /return HelpCircle/);
  });
});

describe("billing usage rows", () => {
  const base = { resetsInDays: 1, aiChatMessages: { used: 95, cap: 100 }, diagnoses: { used: 3, cap: null }, staffSeats: { used: 5, cap: 3 }, products: 7, storage: { usedBytes: 1024 ** 3, capBytes: 2 * 1024 ** 3 } };
  const rows = usageRows(base);
  it("clamps percent, flags near-limit, leaves uncapped rows meterless", () => {
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    assert.equal(by.chat.pct, 95); assert.equal(by.chat.near, true);
    assert.equal(by.seats.pct, 100);
    assert.equal(by.diag.pct, null);
    assert.equal(by.storage.text, "1.00 GB of 2.00 GB"); assert.equal(by.storage.pct, 50);
    assert.equal(by.products.cap, null); assert.equal(by.products.pct, null);
    assert.match(by.chat.note, /Resets in 1 day$/);
  });
});

describe("transfer ownership dialog", () => {
  const s = src("components/dashboard/staff/StaffManagementClient.tsx");
  it("uses the Field + RadioGroup kit with an inline MFA error and strips non-digits", () => {
    assert.match(s, /<RadioGroup\s+legend="New owner"/);
    assert.match(s, /<Field label="Your MFA code" required error=\{mfaError\}/);
    assert.ok(s.includes(String.raw`.replace(/\D/g, "")`));
    assert.doesNotMatch(s, /<Label htmlFor="transfer-mfa"/);
  });
});

describe("case study editor order", () => {
  const s = src("components/dashboard/case-studies/CaseStudyEditorClient.tsx");
  it("puts The story before the summary aside in the DOM (Crop/Location lead on mobile)", () => {
    assert.ok(s.indexOf("The story") < s.indexOf('aria-label="Case study summary"'));
  });
});
