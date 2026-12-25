// SF3 newsletter UI states via renderToString + static scans (no network, no DB).
// Run: npx tsx tests/storefront/sf3-newsletter-ui.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { BrandProvider } from "../../components/storefront/layout/BrandContext";

const read = (p: string) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");

describe("home newsletter form", () => {
  it("renders the real form: email field, consent sentence naming the store, honeypot hidden from people, no fake success", async () => {
    const { Newsletter } = await import("../../components/storefront/sections/Newsletter");
    const content = { headline: "Stay Updated", subheadline: "Offers and tips.", imageUrl: null, source: "tenant", body: { eyebrow: "", highlight: "", trustLine: "", placeholder: "Your email", buttonLabel: "Subscribe", finePrint: "" } };
    const html = renderToString(h(BrandProvider, { brand: { name: "Green Acres", logoUrl: null } }, h(Newsletter, { content: content as never })));
    assert.match(html, /id="newsletter"/);
    assert.match(html, /type="email"/);
    assert.match(html, /I agree to receive emails with offers and farming tips from Green Acres\. I can unsubscribe at any time\./);
    assert.match(html, /type="checkbox"/);
    assert.match(html, /aria-hidden="true" class="absolute -left-\[9999px\]/);
    assert.match(html, /tabindex="-1"/);
    assert.doesNotMatch(html, /not switched on|check back soon|data-testid="newsletter-sent"/);
    assert.doesNotMatch(html, /NaN|Infinity|undefined|\[object/);
  });
});

describe("newsletter landing states (source scan: the auth CSS import cannot load under tsx)", () => {
  it("confirm auto-posts once; unsubscribe waits for a deliberate press; every error has a way out", () => {
    const src = read("components/storefront/newsletter/NewsletterTokenClient.tsx");
    assert.ok(src.includes('mode === "confirm" ? { kind: "working" } : { kind: "idle" }'), "only confirm starts working on load");
    assert.match(src, /started.current/, "StrictMode double effect cannot burn the single-use token");
    assert.match(src, /Yes, unsubscribe me/);
    assert.match(src, /Sign up again/);
    assert.match(src, /expired/);
    assert.match(src, /method: "POST"/);
    assert.doesNotMatch(src, /method: "GET"/);
  });
});

describe("scans", () => {
  it("no inline style/script and no platform fee wording in the newsletter UI", () => {
    for (const f of ["components/storefront/sections/Newsletter.tsx", "components/storefront/newsletter/NewsletterTokenClient.tsx", "components/dashboard/subscribers/SubscribersClient.tsx"]) {
      const src = read(f);
      assert.doesNotMatch(src, /<style[\s>]|dangerouslySetInnerHTML/, f);
      assert.doesNotMatch(src, /stripe fee|platform fee/i, f);
    }
  });
  it("public routes: CSRF wrapper, tenant from the subdomain only, limiter present, tokens never logged", () => {
    for (const f of ["app/api/storefront/newsletter/route.ts", "app/api/storefront/newsletter/confirm/route.ts", "app/api/storefront/newsletter/unsubscribe/route.ts"]) {
      const src = read(f);
      assert.match(src, /withCsrfCheck\(tenantSubdomainFromRequest/, f);
      assert.match(src, /resolveCustomerApiTenant\(req\)/, f);
      assert.match(src, /limit\(/, f);
      assert.doesNotMatch(src, /console\.(log|info|error)\([^)]*token/i, f);
    }
    assert.match(read("app/api/storefront/newsletter/route.ts"), /onError: "closed"/);
  });
  it("subscribers: role gate, plan-free, nav + manifest + purge + erasure wired", () => {
    assert.match(read("lib/newsletter/route-guard.ts"), /\["tenant_owner", "tenant_admin"\]/);
    assert.match(read("lib/dashboard-nav.ts"), /subscribers: \{ key: "subscribers"/);
    assert.match(read("lib/inngest/functions/tenant-deletion-expiry.ts"), /newsletterSubscriber\.deleteMany/);
    assert.match(read("lib/profile/delete-account.ts"), /newsletterSubscriber\.deleteMany/);
    assert.match(read("lib/demo/provision.ts"), /newsletterSubscriber\.deleteMany/);
    assert.match(read("lib/audit/action-labels.ts"), /subscribers_exported: "visible"/);
  });
});

describe("footer WhatsApp quick contact", () => {
  it("only an international-format support phone becomes a wa.me link", async () => {
    const { whatsappHref } = await import("../../components/storefront/layout/StorefrontFooter");
    assert.equal(whatsappHref("+254 700 000 123"), "https://wa.me/254700000123");
    assert.equal(whatsappHref("+92 (300) 1234567"), "https://wa.me/923001234567");
    for (const bad of [null, undefined, "", "0300 1234567", "12345", "+12", "+" + "9".repeat(16), "call me"]) assert.equal(whatsappHref(bad as string | null), null, String(bad));
  });
});

describe("signing secret", () => {
  it("falls back to NEXTAUTH_SECRET like the session tokens do (a live 500 was caused by reading AUTH_SECRET only)", async () => {
    const src = read("lib/newsletter/service.ts");
    assert.match(src, /process\.env\.AUTH_SECRET \|\| process\.env\.NEXTAUTH_SECRET/);
    const saved = { a: process.env.AUTH_SECRET, n: process.env.NEXTAUTH_SECRET, e: process.env.NODE_ENV };
    try {
      delete process.env.AUTH_SECRET;
      process.env.NEXTAUTH_SECRET = "only-nextauth-secret";
      (process.env as Record<string, string>).NODE_ENV = "production";
      process.env.RESEND_API_KEY ||= "re_test_dummy"; // the module builds a client at import; nothing is sent here
      const { signUnsubscribeToken, parseUnsubscribeToken, hashIp } = await import("../../lib/newsletter/service");
      const t = signUnsubscribeToken("tenantA", "sub1");
      assert.equal(parseUnsubscribeToken("tenantA", t), "sub1");
      assert.equal(hashIp("1.2.3.4").length, 32);
    } finally {
      if (saved.a === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = saved.a;
      if (saved.n === undefined) delete process.env.NEXTAUTH_SECRET; else process.env.NEXTAUTH_SECRET = saved.n;
      (process.env as Record<string, string | undefined>).NODE_ENV = saved.e;
    }
  });
});
