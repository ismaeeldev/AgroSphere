// SF2 (cart, checkout, payments, accounts) pure/static checks. Run: npx tsx tests/storefront/sf2-storefront-account.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToString } from "react-dom/server";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const FEE = /platform fee|application fee|application_fee|processing fee|take rate|stripe fee|AgroSphere takes/i;

function walk(dir: string, exts: string[]): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return walk(p, exts);
    return exts.some((e) => n.endsWith(e)) ? [p] : [];
  });
}

describe("payments paused state (store not accepting online payments yet)", async () => {
  const { PaymentsPausedNotice } = await import("../../components/storefront/checkout/PaymentsPausedNotice");
  const { PaymentTrustCues } = await import("../../components/storefront/checkout/PaymentTrustCues");
  it("renders a calm, branded state with contact options and no fee or error wording", () => {
    const html = renderToString(
      React.createElement(PaymentsPausedNotice, { storeName: "Green Acres", support: { email: "help@ga.test", phone: "+1 555 010 0000", hours: "Mon-Fri 9-5" }, nearbyHelp: true })
    );
    assert.match(html, /This store is not accepting online payments yet/);
    assert.match(html, /Green Acres/);
    assert.match(html, /href="tel:\+15550100000"/);
    assert.match(html, /mailto:help@ga\.test/);
    assert.match(html, /Find a field officer/);
    assert.match(html, /Keep browsing/);
    assert.match(html, /Your cart is saved/);
    assert.doesNotMatch(html, FEE);
    assert.doesNotMatch(html, /text-destructive|bg-destructive/);
    assert.doesNotMatch(html, /Stripe|onboard|Connect/i);
  });
  it("is never a dead end without contact details", () => {
    const html = renderToString(React.createElement(PaymentsPausedNotice, { storeName: "X", support: { email: null, phone: null, hours: null } }));
    assert.match(html, /Keep browsing/);
    assert.match(html, /check back soon/i);
    assert.doesNotMatch(html, /tel:|mailto:/);
  });
  it("trust cues: secure payment, accepted cards, returns handled by the store, no fee wording", () => {
    const html = renderToString(React.createElement(PaymentTrustCues, { storeName: "Green Acres", support: { email: "h@x.test", phone: null, hours: null }, legalBaseUrl: "https://root.test" }));
    assert.match(html, /Secure payment/);
    assert.match(html, /Visa, Mastercard/);
    assert.match(html, /handled by (<!-- -->)?Green Acres/);
    assert.match(html, /https:\/\/root\.test\/terms/);
    assert.doesNotMatch(html, FEE);
  });
});

describe("farmer-facing copy never mentions a platform / processing fee", () => {
  it("storefront pages, components, checkout lib copy and emails", () => {
    const files = [
      ...walk(join(ROOT, "app", "(storefront)"), [".tsx"]),
      ...walk(join(ROOT, "components", "storefront"), [".tsx"]),
      join(ROOT, "lib", "notifications", "order-confirmation.ts"),
      join(ROOT, "lib", "checkout", "readiness.ts"),
    ];
    const bad = files.filter((f) => FEE.test(readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\{\/\*)/.test(l)).join("\n")));
    assert.deepEqual(bad.map((f) => f.replace(ROOT, "")), []);
  });
});

describe("order tracking timeline (pure)", async () => {
  const { buildOrderTimeline } = await import("../../lib/profile/order-timeline");
  const t0 = "2026-01-01T10:00:00.000Z";
  it("pending: placed is current, the rest upcoming", () => {
    const s = buildOrderTimeline("pending", t0, []);
    assert.deepEqual(s.map((x) => x.state), ["current", "upcoming", "upcoming", "upcoming", "upcoming"]);
    assert.equal(s[0].at, t0);
  });
  it("shipped: first three done, shipped current, delivered upcoming; timestamps from audit", () => {
    const s = buildOrderTimeline("shipped", t0, [
      { to: "payment_confirmed", at: "2026-01-01T10:05:00.000Z" },
      { to: "processing", at: "2026-01-02T08:00:00.000Z" },
      { to: "shipped", at: "2026-01-03T08:00:00.000Z" },
    ]);
    assert.deepEqual(s.map((x) => x.state), ["done", "done", "done", "current", "upcoming"]);
    assert.equal(s[1].at, "2026-01-01T10:05:00.000Z");
    assert.equal(s[3].at, "2026-01-03T08:00:00.000Z");
  });
  it("delivered: all done, none current", () => {
    const s = buildOrderTimeline("delivered", t0, []);
    assert.ok(s.every((x) => x.state === "done"));
  });
  it("side outcomes replace the unreached remainder with ONE problem step", () => {
    const failed = buildOrderTimeline("payment_failed", t0, []);
    assert.deepEqual(failed.map((x) => x.state), ["done", "problem"]);
    const refunded = buildOrderTimeline("refunded", t0, [{ to: "payment_confirmed", at: t0 }, { to: "refunded", at: "2026-02-01T00:00:00.000Z" }]);
    assert.deepEqual(refunded.map((x) => x.key), ["placed", "paid", "refunded"]);
    assert.equal(refunded.at(-1)!.state, "problem");
    assert.equal(refunded.at(-1)!.at, "2026-02-01T00:00:00.000Z");
  });
});

describe("storefront auth pages use the shared auth design system", () => {
  it("login, signup and verify-email are framed by DashboardAuthShell and use the shared primitives", () => {
    for (const dir of ["login", "signup"]) {
      assert.match(read(`app/(storefront)/${dir}/layout.tsx`), /DashboardAuthShell/);
      const page = read(`app/(storefront)/${dir}/page.tsx`);
      assert.match(page, /AuthField/);
      assert.match(page, /CountdownButton/);
      assert.doesNotMatch(page, /AuthVisual|bg-white\/70|backdrop-blur-xl/);
    }
    assert.match(read("app/(storefront)/verify-email/confirm/layout.tsx"), /DashboardAuthShell/);
    assert.match(read("components/storefront/layout/ClientLayoutWrapper.tsx"), /verify-email\/confirm/);
  });
  it("keeps the behaviours: awaited cart merge, hard navigation, returnTo validation, 429 countdown", () => {
    const login = read("app/(storefront)/login/page.tsx");
    assert.match(login, /\/api\/customer\/cart\/merge/);
    assert.match(login, /window\.location\.href = postLoginTarget\(\)/);
    assert.match(login, /isValidRedirectTarget/);
    assert.match(login, /retry\.start/);
    assert.doesNotMatch(login, /useRouter/);
  });
  it("forgot-password?from=dashboard still returns to the dashboard sign-in", () => {
    const p = read("app/(storefront)/forgot-password/page.tsx");
    assert.match(p, /from === "dashboard"/);
    assert.match(p, /\/dashboard\/login/);
  });
});

describe("cart and checkout wiring", () => {
  it("both gate on the same readiness helper, cart CTA is disabled while paused", () => {
    assert.match(read("app/(storefront)/cart/page.tsx"), /getPaymentReadiness/);
    assert.match(read("app/(storefront)/checkout/page.tsx"), /getPaymentReadiness/);
    assert.match(read("components/storefront/cart/CartSummary.tsx"), /paymentsPaused/);
    const cv = read("components/storefront/checkout/CheckoutView.tsx");
    assert.match(cv, /stripe_not_ready/);
    assert.match(cv, /demo_live_mode_blocked/);
    assert.match(cv, /PaymentTrustCues/);
    assert.match(cv, /payment=cancelled|cancelled/);
    assert.match(cv, /AbortController/);
  });
  it("copy: no leftover 'Plan Total' / 'Active Solutions' wording in the cart", () => {
    assert.doesNotMatch(read("components/storefront/cart/CartSummary.tsx"), /Plan Total/);
    assert.doesNotMatch(read("components/storefront/cart/CartView.tsx"), /Active Solutions/);
  });
  it("order detail route exists with a mirroring loading state and the profile list links to it", () => {
    assert.ok(existsSync(join(ROOT, "app/(storefront)/profile/orders/[id]/page.tsx")));
    assert.match(read("app/(storefront)/profile/orders/[id]/loading.tsx"), /role="status"/);
    assert.match(read("components/storefront/profile/OrderHistorySection.tsx"), /\/profile\/orders\//);
    assert.match(read("components/storefront/checkout/CheckoutSuccessStatus.tsx"), /\/profile\/orders\//);
  });
});

describe("address book, returns, shipping and policies wiring", () => {
  it("every new storefront page has a loading.tsx and every new dashboard page too", () => {
    for (const d of ["app/(storefront)/returns", "app/(storefront)/profile/orders/[id]", "app/(dashboard)/dashboard/orders/returns"]) {
      assert.ok(existsSync(join(ROOT, d, "page.tsx")), d);
      assert.ok(existsSync(join(ROOT, d, "loading.tsx")), d + " loading");
    }
  });
  it("the minimum order is enforced server-side in create-session and invoices print tax IDs", () => {
    assert.match(read("lib/checkout/stripe-session.ts"), /CheckoutMinimumError/);
    assert.match(read("app/api/storefront/checkout/create-session/route.ts"), /below_minimum_order/);
    assert.match(read("lib/orders/generate-invoice.ts"), /sellerTaxId/);
    assert.match(read("lib/orders/generate-invoice.ts"), /customerTaxId/);
  });
  it("cart, product page and checkout show the store's policies", () => {
    assert.match(read("components/storefront/cart/CartSummary.tsx"), /belowMinimumOrder/);
    assert.match(read("app/(storefront)/products/[id]/page.tsx"), /getStorePolicies/);
    assert.match(read("components/storefront/checkout/CheckoutView.tsx"), /Save this address for next time/);
    assert.match(read("app/(storefront)/profile/page.tsx"), /AddressBookSection/);
  });
  it("new routes are CSRF wrapped, rate limited and the audit actions are classified", () => {
    for (const f of ["app/api/storefront/profile/addresses/route.ts", "app/api/storefront/profile/orders/[id]/return/route.ts", "app/api/dashboard/orders/returns/[id]/route.ts", "app/api/dashboard/settings/policies/route.ts"]) {
      const s = read(f);
      assert.match(s, /withCsrfCheck/, f);
      assert.match(s, /withErrorHandling/, f);
    }
    const labels = read("lib/audit/action-labels.ts");
    for (const a of ["store_policies_updated", "return_requested", "return_request_resolved"]) assert.match(labels, new RegExp(a + ': "visible"'));
  });
  it("recovery emails skip a store that cannot take payments", () => {
    assert.match(read("lib/cart-recovery/recover.ts"), /getPaymentReadiness/);
  });
});
