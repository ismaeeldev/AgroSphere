/* eslint-disable @typescript-eslint/no-explicit-any -- hostile-payload harness over many differently typed builders */
// Closing pass F item 9: renders EVERY transactional email builder with hostile user content, asserts nothing unescaped reaches the HTML,
// that every href is a well-formed http(s) URL (tenant links on the tenant's own host), and writes each rendered HTML file to a scratch folder
// for eyeballing. No DB, no network: the send-style functions are captured through a Resend stub.
// Run: npx tsx --env-file=.env.local tests/closing/closing-f-email-templates.test.mts   (OUT_DIR=<dir> to choose where the .html files go)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const OUT = process.env.OUT_DIR ?? path.join(process.cwd(), "..", "email-render-out");
fs.mkdirSync(OUT, { recursive: true });

const { resend } = await import("../../lib/resend");
const captured: { to: unknown; subject: string; html: string }[] = [];
(resend.emails as any).send = async (p: any) => { captured.push({ to: p.to, subject: String(p.subject), html: String(p.html) }); return { data: { id: "cap" }, error: null }; };

const H = `<img src=x onerror=alert(1)>"'&<script>alert(9)</script>`;
const ROOT = process.env.ROOT_DOMAIN ?? "localhost:3000";
const SUB = "acme-farm";
const tenantUrl = (p: string) => `http://${SUB}.${ROOT}${p}`;

const { buildOrderConfirmationHtml } = await import("../../lib/notifications/order-confirmation");
const billing = await import("../../lib/notifications/platform-billing");
const refunds = await import("../../lib/notifications/refunds-disputes");
const { buildResetEmail, buildPasswordChangedEmail } = await import("../../lib/password-reset-email");
const { onboardingEmail } = await import("../../lib/onboarding-sequence");
const { buildDigestEmail } = await import("../../lib/orders/low-stock-digest");
const { buildAbandonedCartEmail } = await import("../../lib/cart-recovery/recover");
const { buildBackInStockEmail } = await import("../../lib/stock-watch/notify");
const support = await import("../../lib/support/notify");
const applicant = await import("../../lib/notifications/tenant-applicant");
const deletion = await import("../../lib/notifications/tenant-deletion");

type Mail = { name: string; subject?: string; html: string; tenantHost?: boolean };
const mails: Mail[] = [];
const add = (name: string, m: { subject?: string; html: string }, tenantHost = false) => mails.push({ name, subject: m.subject, html: m.html, tenantHost });

add("order-confirmation", { html: buildOrderConfirmationHtml({ orderId: "ordclosingf001", customerEmail: "c@x.test", customerName: H, tenantName: H, oversold: false, currency: "USD", items: [{ name: H, price: 10, quantity: 2 }], subtotal: 20, discountAmount: 0, tax: 1, total: 21, shippingAddress: { fullName: H, line1: H, line2: H, city: H, region: H, postalCode: H, country: "US", phone: H }, support: { email: "help@x.test", phone: H, hours: H } } as any) });
add("dunning", billing.dunningReminderEmail({ to: "o@x.test", tenantName: H, amountDueMinor: 2500, currency: "usd", graceDaysLeft: 3 }));
add("dunning-suspended", billing.dunningReminderEmail({ to: "o@x.test", tenantName: H, amountDueMinor: 2500, currency: "usd", graceDaysLeft: 0, suspended: true }));
add("trial-reminder", billing.trialReminderEmail({ to: "o@x.test", tenantName: H, daysLeft: 3 }));
add("refund", refunds.buildRefundEmail({ orderId: "ordclosingf001", customerEmail: "c@x.test", customerName: H, tenantName: H, currency: "USD", refundAmount: 5, totalRefunded: 5, orderTotal: 21, fullRefund: false, initiatedBy: "staff" }));
for (const kind of ["opened", "won", "lost"] as const)
  add(`dispute-${kind}`, refunds.buildDisputeEmail({ tenantName: H, orderId: "ordclosingf001", kind, amount: 21, currency: "USD", reason: H, evidenceDueBy: new Date("2026-12-01T00:00:00Z") } as any));
for (const a of ["staff", "customer", "platform"] as const) {
  add(`reset-${a}`, buildResetEmail(a, tenantUrl("/reset-password?token=abc123")), a !== "platform");
  add(`password-changed-${a}`, buildPasswordChangedEmail(a, tenantUrl("/dashboard/login")), a !== "platform");
}
add("onboarding-1", onboardingEmail({ name: H, subdomain: SUB }, 1), true);
add("onboarding-2", onboardingEmail({ name: H, subdomain: SUB }, 2), true);
add("low-stock-digest", buildDigestEmail(H, [{ name: H, stock: 1, threshold: 5 }]));
add("abandoned-cart", buildAbandonedCartEmail({ tenantName: H, lines: [{ name: H, quantity: 2, image: `https://img.test/a.png?x=${encodeURIComponent(H)}` }, { name: H, quantity: 1, image: "javascript:alert(1)" }], cartUrl: tenantUrl("/cart"), unsubscribeUrl: tenantUrl("/unsubscribe?t=abc") }), true);
add("back-in-stock", buildBackInStockEmail({ tenantName: H, productName: H, productUrl: tenantUrl("/products/p1"), cancelUrl: tenantUrl("/stock-watch/cancel?t=abc"), image: "https://img.test/p.png" }), true);
add("ticket-created", support.ticketCreatedEmail({ id: "t1", subject: H, type: H, priority: "priority", tenantName: H, body: H }));
add("ticket-staff-reply", support.staffReplyEmail({ subject: H, body: H }));
add("ticket-resolved", support.ticketResolvedEmail({ subject: H }));
add("ticket-tenant-reply", support.tenantReplyEmail({ subject: H, tenantName: H, body: H }));

// send-style functions (captured through the Resend stub)
await applicant.sendTenantRejectionEmail({ tenantId: "tenantclosingf1", ownerEmail: "o@x.test", ownerName: H, companyName: H, reason: H });
await applicant.sendImpersonationNotificationEmail({ ownerEmail: "o@x.test", ownerName: H, staffName: H, reason: H, startedAt: new Date("2026-11-19T10:00:00Z"), tenantName: H });
await deletion.sendCustomerDataExportEmail({ customerEmail: "c@x.test", customerName: H, tenantName: H, deletionDate: H });
await billing.sendSuspensionNotice({ to: "o@x.test", tenantName: H });
await billing.sendPriceChangeNotice({ to: "o@x.test", tenantName: H, tierName: H, oldMinor: 1000, newMinor: 2000, lockEndsOn: H });
await billing.sendRelockNotice({ to: "o@x.test", tenantName: H, oldMinor: 1000, newMinor: 2000 });
await billing.sendTrialSuspensionNotice({ to: "o@x.test", tenantName: H });
captured.forEach((c, i) => add(`sent-${i + 1}`, c));

let failures = 0;
const check = (n: string, f: () => void) => { try { f(); console.log("  ok  ", n); } catch (e) { failures++; console.log("  FAIL", n, (e as Error).message); } };

for (const m of mails) {
  fs.writeFileSync(path.join(OUT, `${m.name}.html`), `<!doctype html><meta charset="utf-8"><title>${m.name}</title>${m.html}`);
  check(`${m.name}: hostile content is escaped`, () => {
    assert.ok(!/<script/i.test(m.html), "raw <script");
    assert.ok(!m.html.includes("<img src=x"), "raw injected <img");
    assert.ok(!m.html.includes(`"'&<`), "raw quote/amp/angle run");
    assert.ok(!/ onerror=/i.test(m.html.replace(/&lt;img src=x onerror=alert\(1\)&gt;/g, "")), "live event handler attribute");
    assert.ok(!/javascript:/i.test(m.html), "javascript: URL");
    if (m.subject !== undefined) assert.ok(!/[\r\n]/.test(m.subject), "CR/LF in subject");
  });
  check(`${m.name}: every href is a valid http(s) URL${m.tenantHost ? " on the tenant host" : ""}`, () => {
    for (const h of m.html.matchAll(/href="([^"]*)"/g)) {
      const raw = h[1].replace(/&amp;/g, "&");
      let u: URL;
      try { u = new URL(raw); } catch { throw new Error(`unparseable href ${raw}`); }
      if (u.protocol === "mailto:" || u.protocol === "tel:") continue;
      assert.ok(u.protocol === "http:" || u.protocol === "https:", `bad scheme ${raw}`);
      if (m.tenantHost) assert.equal(u.host, `${SUB}.${ROOT}`, `link leaves the tenant domain: ${raw}`);
    }
  });
}
check("rendered every template (>= 30 files)", () => assert.ok(mails.length >= 30, String(mails.length)));
console.log(`rendered ${mails.length} templates to ${OUT}; failures: ${failures}`);
process.exit(failures ? 1 : 0);
