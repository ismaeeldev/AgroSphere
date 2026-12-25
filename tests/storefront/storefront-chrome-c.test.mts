// SF-C chrome rules: announcement / closed notice resolution, policy parsing, checkout gate, and static guards for the mini-cart,
// instant search, footer newsletter and policy pages. Run: npx tsx tests/storefront/storefront-chrome-c.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { EMPTY_POLICIES, isSafeAnnouncementLink, parsePolicyInput, resolveStoreNotice } from "../../lib/store-policies/shared";
import { assessCheckoutGate } from "../../lib/checkout/take-rate";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const NOW = new Date("2026-11-20T12:00:00Z");
const base = { ...EMPTY_POLICIES };

describe("resolveStoreNotice", () => {
  it("nothing configured -> no bar", () => assert.equal(resolveStoreNotice(base, NOW), null));
  it("announcement shows until its end date, then disappears", () => {
    const p = { ...base, announcementText: "Free delivery this week", announcementEndsAt: "2026-11-21T00:00:00.000Z" };
    assert.equal(resolveStoreNotice(p, NOW)?.kind, "announcement");
    assert.equal(resolveStoreNotice(p, new Date("2026-11-21T00:00:01Z")), null);
  });
  it("closed message wins over an announcement", () => {
    const n = resolveStoreNotice({ ...base, announcementText: "Sale", storeClosedMessage: "Closed for Eid until the 25th" }, NOW);
    assert.equal(n?.kind, "closed");
    assert.equal(n?.text, "Closed for Eid until the 25th");
  });
});

describe("policy parsing", () => {
  it("accepts https and internal links, refuses javascript:, protocol-relative and http-less junk", () => {
    assert.ok(isSafeAnnouncementLink("/products"));
    assert.ok(isSafeAnnouncementLink("https://example.com/x"));
    for (const bad of ["javascript:alert(1)", "//evil.com", "http://example.com", "data:text/html,x", "\evil"]) assert.equal(isSafeAnnouncementLink(bad), false, bad);
    const r = parsePolicyInput({ announcementText: "Hi", announcementLink: "javascript:alert(1)" });
    assert.equal(r.ok, false);
  });
  it("drops link and end date when there is no announcement text; rejects multi-line announcement; validates the date", () => {
    const r = parsePolicyInput({ announcementLink: "/products", announcementEndsAt: "2026-12-01" });
    assert.ok(r.ok && r.data.announcementLink === null && r.data.announcementEndsAt === null);
    assert.equal(parsePolicyInput({ announcementText: "a\nb" }).ok, false);
    assert.equal(parsePolicyInput({ announcementText: "a", announcementEndsAt: "not a date" }).ok, false);
  });
});

describe("checkout gate honours a closed store", () => {
  const ok = { stripeConnectAccountId: "acct_1", stripeOnboardingComplete: true, isDemo: false, stripeSecretKey: "sk_test_x" };
  it("open -> ok, closed -> store_closed with the tenant message", () => {
    assert.equal(assessCheckoutGate({ ...ok, storeClosedMessage: null }).ok, true);
    const g = assessCheckoutGate({ ...ok, storeClosedMessage: "Back Monday" });
    assert.ok(!g.ok && g.reason === "store_closed" && g.message === "Back Monday");
  });
});

describe("static guards", () => {
  it("mini-cart + search actions take no tenant or cart id from the client", () => {
    const a = read("app/(storefront)/chrome-actions.ts");
    assert.match(a, /export async function getMiniCartAction\(\)/);
    assert.doesNotMatch(a, /tenantId: string/);
  });
  it("instant search is a combobox with keyboard nav; mini-cart uses the focus-trapping Sheet", () => {
    const s = read("components/storefront/layout/InstantSearch.tsx");
    assert.match(s, /role="combobox"/);
    assert.match(s, /ArrowDown/);
    assert.match(read("components/storefront/layout/MiniCartPanel.tsx"), /SheetContent/);
  });
  it("footer newsletter posts to the real endpoint and reserves its result slot", () => {
    const f = read("components/storefront/layout/FooterNewsletter.tsx");
    assert.match(f, /\/api\/storefront\/newsletter/);
    assert.match(f, /min-h-10/);
    assert.match(f, /aria-live="polite"/);
  });
  it("policy pages exist and the footer links to them", () => {
    assert.ok(existsSync(new URL("../../app/(storefront)/policies/privacy/page.tsx", import.meta.url)));
    assert.ok(existsSync(new URL("../../app/(storefront)/policies/terms/page.tsx", import.meta.url)));
    assert.match(read("components/storefront/layout/StorefrontFooter.tsx"), /\/policies\/privacy/);
  });
  it("migration adds the six Tenant columns", () => {
    const m = read("prisma/migrations/20261121090000_storefront_announcement_policies/migration.sql");
    for (const c of ["announcementText", "announcementLink", "announcementEndsAt", "storeClosedMessage", "privacyPolicy", "termsPolicy"]) assert.match(m, new RegExp(c));
  });
});

describe("chat bubble never covers page controls", () => {
  it("uses safe-area offset, a 48px mobile target, and main reserves space under it", () => {
    const w = read("components/storefront/chatbot/ChatWidget.tsx");
    assert.match(w, /env\(safe-area-inset-bottom/);
    assert.match(w, /size-12/);
    assert.match(read("components/storefront/layout/ClientLayoutWrapper.tsx"), /max-md:pb-\[calc\(4rem\+env\(safe-area-inset-bottom/);
  });
});
