// Audit B round 4 regression: B-002, B-003, SD-316, SD-318, SD-319, SD-305. No DB needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { priceChanged, cartPriceNotices, type CartLine } from "../../lib/cart/cart";
import { parseTracking } from "../../lib/orders/tracking";
import { trackingHtml } from "../../lib/notifications/orders";
import { buildOrderConfirmationHtml, customerOrderUrl } from "../../lib/notifications/order-confirmation";
import { READINESS_TTL_S, readinessTag, invalidatePaymentReadiness } from "../../lib/checkout/readiness";

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

// B-002: short TTL, tagged, invalidated on every Connect readiness change; invalidation never throws outside Next.
assert.ok(READINESS_TTL_S <= 10);
assert.equal(readinessTag("t1"), "payment-readiness:t1");
invalidatePaymentReadiness("t1");
assert.match(src("lib/stripe/handlers/account-status.ts"), /invalidatePaymentReadinessByAccount\(accountId\)/);
assert.match(src("app/(dashboard)/dashboard/billing/stripe/return/page.tsx"), /invalidatePaymentReadiness\(tenantId\)/);
assert.match(src("lib/stripe/connect.ts"), /invalidatePaymentReadiness\(tenantId\)/);

// B-003: ownership checked in a layout (outside the loading boundary) so the response is a real 404.
const lay = src("app/(storefront)/profile/orders/[id]/layout.tsx");
assert.match(lay, /customerOwnsOrder/);
assert.match(lay, /notFound\(\)/);
assert.match(src("app/(storefront)/profile/orders/not-found.tsx"), /\[id\]\/not-found/);

// SD-316: server-enforced before block check / cart / Stripe.
const cs = src("app/api/storefront/checkout/create-session/route.ts");
const iVerify = cs.indexOf("email_not_verified");
assert.ok(iVerify > 0 && iVerify < cs.indexOf("assertNotBlocked(tenantId"), "unverified gate runs first");
assert.match(cs, /!customer\.emailVerified/);
assert.match(src("components/storefront/checkout/CheckoutView.tsx"), /data-testid="email-unverified"/);

// SD-318
assert.equal(priceChanged(null, 5), false);
assert.equal(priceChanged(5, 5), false);
assert.equal(priceChanged(5.0, 5.004), false);
assert.equal(priceChanged(5, 6), true);
const line = (o: Partial<CartLine>) => ({ name: "Neem Oil", currency: "USD", priceLabel: "$6.00", addedPrice: 5, priceChanged: true, ...o }) as CartLine;
const n = cartPriceNotices([line({}), line({ name: "Same", priceChanged: false })]);
assert.equal(n.length, 1);
assert.equal(n[0].name, "Neem Oil");
assert.match(n[0].from, /5/);
assert.match(src("components/storefront/PriceChangeNotice.tsx"), /charged the current price/);

// SD-319
assert.deepEqual(parseTracking({}), { ok: true, value: { trackingNumber: null, trackingCarrier: null } });
assert.deepEqual(parseTracking({ trackingNumber: "  1Z999  ", trackingCarrier: "UPS" }), { ok: true, value: { trackingNumber: "1Z999", trackingCarrier: "UPS" } });
assert.equal(parseTracking({ trackingNumber: "x".repeat(65) }).ok, false);
assert.equal(parseTracking({ trackingCarrier: "x".repeat(41) }).ok, false);
assert.equal(parseTracking({ trackingNumber: "a\u0000b" }).ok, false);
assert.equal(parseTracking({ trackingNumber: 5 }).ok, false);
const th = trackingHtml("shipped", "<img src=x onerror=alert(1)>", "<b>UPS</b>");
assert.ok(!th.includes("<img") && !th.includes("<b>"), "escaped");
assert.equal(trackingHtml("processing", "123", null), "");
assert.match(trackingHtml("shipped", "123", "UPS"), /123.*UPS/);

// SD-305
const base = { orderId: "ord_1", customerName: "A", customerEmail: "a@b.co", tenantName: "T", oversold: false, currency: "USD", items: [], subtotal: 1, discountAmount: 0, total: 1, shippingAddress: {} };
const url = customerOrderUrl("shop", "ord_1");
assert.match(url, /^https?:\/\/shop\..+\/profile\/orders\/ord_1$/);
assert.ok(buildOrderConfirmationHtml({ ...base, orderUrl: url }).includes(`href="${url}"`));
assert.match(buildOrderConfirmationHtml(base), /available soon/);
console.log("audit-b4-storefront-fixes ok");
