// SF-B audit regressions (catalog, selling, orders). Run: npx tsx tests/storefront/sfb-catalog-orders-audit.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deliveryImageUrl } from "../../lib/storefront/image-delivery";
import { derivePaymentStatus } from "../../lib/orders/transitions";

const read = (p: string) => readFileSync(p, "utf8");
const ORIG = "https://res.cloudinary.com/demo/image/upload/v1794774771/agrosphere/t1/products/a.png";

describe("SFB-01 Cloudinary delivery sizing", () => {
  it("inserts f_auto,q_auto,c_limit and a 2x width after /image/upload/", () => {
    assert.equal(deliveryImageUrl(ORIG, 360), "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_720/v1794774771/agrosphere/t1/products/a.png");
  });
  it("caps the width and never touches foreign, transformed, authenticated, pdf or empty values", () => {
    assert.match(deliveryImageUrl(ORIG, 5000)!, /w_2400/);
    assert.equal(deliveryImageUrl(null, 100), null);
    assert.equal(deliveryImageUrl("/images/x.png", 100), "/images/x.png");
    assert.equal(deliveryImageUrl("/images/products/pestKill.png", 180), "/_next/image?url=%2Fimages%2Fproducts%2FpestKill.png&w=384&q=75");
    assert.equal(deliveryImageUrl("https://example.com/a.png", 100), "https://example.com/a.png");
    const transformed = "https://res.cloudinary.com/demo/image/upload/c_fill,w_10/v1/a.png";
    assert.equal(deliveryImageUrl(transformed, 100), transformed);
    const auth = "https://res.cloudinary.com/demo/image/authenticated/v1/a.png";
    assert.equal(deliveryImageUrl(auth, 100), auth);
    const pdf = "https://res.cloudinary.com/demo/image/upload/v1/label.pdf";
    assert.equal(deliveryImageUrl(pdf, 100), pdf);
  });
  it("storefront cards, cart, checkout, bundles and the dashboard thumbnails use it", () => {
    for (const f of ["components/storefront/catalog/ProductCard.tsx", "components/storefront/cart/CartItem.tsx", "components/storefront/checkout/CheckoutSummary.tsx", "components/storefront/bundles/BundleVisual.tsx", "components/dashboard/SafeImg.tsx"]) {
      assert.match(read(f), /deliveryImageUrl/, f);
    }
  });
});

describe("SFB-02 Stripe connect links route MFA-less owners to enrolment", () => {
  for (const f of ["app/api/dashboard/billing/stripe/connect/route.ts", "app/api/dashboard/billing/stripe/dashboard/route.ts"]) {
    it(f, () => {
      const s = read(f);
      assert.match(s, /err\.type === "mfa_required"/);
      assert.match(s, /\/dashboard\/mfa-required\?returnTo=/);
    });
  }
});

describe("SFB-03 every product image reaches the storefront detail page", () => {
  it("has a photo selector driven by product.images", () => {
    const s = read("app/(storefront)/products/[id]/ProductDetailsClient.tsx");
    // SF1: the selector moved into the shared ProductGallery (thumbnails, keyboard, swipe), fed product.images.
    assert.match(s, /<ProductGallery images=\{product\.images\}/);
    assert.match(read("components/storefront/catalog/ProductGallery.tsx"), /images\.map/);
  });
});

describe("SFB-04 bundle price uses the storefront money format", () => {
  it("BundleCard formats with Intl instead of 'USD 70.00'", () => {
    const s = read("components/storefront/bundles/BundleCard.tsx");
    assert.match(s, /formatMoney\(bundle\.price, bundle\.currency\)/);
    assert.doesNotMatch(s, /bundle\.currency\} \{bundle\.price\.toFixed/);
  });
});

describe("SFB-05 fully discounted orders are not 'paid off-platform'", () => {
  it("labels a zero-total order with no PaymentIntent 'No payment due'", () => {
    assert.equal(derivePaymentStatus("payment_confirmed", null, null, "0.00"), "No payment due");
    assert.equal(derivePaymentStatus("delivered", null, null, 0), "No payment due");
  });
  it("keeps the other labels", () => {
    assert.equal(derivePaymentStatus("payment_confirmed", null, null, "10.00"), "Paid (off-platform)");
    assert.equal(derivePaymentStatus("payment_confirmed", "pi_1", null, 0), "Paid");
    assert.equal(derivePaymentStatus("payment_confirmed", null), "Paid (off-platform)");
    assert.equal(derivePaymentStatus("pending", null, null, 0), "Awaiting payment");
  });
});

describe("SFB-06 product JSON-LD and checkout CSP", () => {
  it("product page emits schema.org Product with an escaped payload", () => {
    const s = read("app/(storefront)/products/[id]/page.tsx");
    assert.match(s, /application\/ld\+json/);
    // SF-A-03: the payload now comes from lib/seo/product-jsonld.ts
    const ld = read("lib/seo/product-jsonld.ts");
    assert.match(ld, /schema\.org\/InStock/);
    assert.ok(ld.includes("u003c") && s.includes("ldScriptJson"));
  });
  it("checkout schema runs jitless so the CSP (no eval) is not violated", () => {
    assert.match(read("lib/checkout/shared.ts"), /z\.config\(\{ jitless: true \}\)/);
  });
});

describe("SFB-07 server pages never import values from 'use client' modules", () => {
  it("audit and staff lists import their URL constants from client-safe modules", () => {
    assert.match(read("lib/audit/shared.ts"), /export const AUDIT_EXTRA_KEYS/);
    assert.match(read("lib/staff-roles.ts"), /export const STAFF_SORTS/);
    assert.doesNotMatch(read("app/(dashboard)/dashboard/audit/page.tsx"), /AUDIT_EXTRA_KEYS[^;]*components\/dashboard\/audit\/AuditLogClient/);
    assert.doesNotMatch(read("app/(dashboard)/dashboard/staff/page.tsx"), /STAFF_SORTS[^;]*StaffManagementClient/);
  });
  it("no server page/layout imports a non-component binding from a client module", async () => {
    const { readdirSync, existsSync } = await import("node:fs");
    const path = await import("node:path");
    const walk = (d: string, o: string[] = []): string[] => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, o); else if (/page\.tsx$|layout\.tsx$/.test(e.name)) o.push(p); } return o; };
    const isClient = (f: string) => /^\s*["']use client["']/.test(read(f).slice(0, 200));
    const resolve = (spec: string) => { if (!spec.startsWith("@/")) return null; const b = spec.slice(2); for (const x of [".tsx", ".ts"]) if (existsSync(b + x)) return b + x; return null; };
    const offenders: string[] = [];
    for (const f of walk("app")) {
      const s = read(f);
      if (isClient(f)) continue;
      for (const m of s.matchAll(/import\s+(?!type)\{([^}]*)\}\s+from\s+["']([^"']+)["']/g)) {
        const t = resolve(m[2]);
        if (!t || !isClient(t)) continue;
        for (const raw of m[1].split(",")) {
          const n = raw.trim().split(/\s+as\s+/)[0];
          if (n && !n.startsWith("type ") && (!/^[A-Z][a-z]/.test(n) || /^[A-Z0-9_]+$/.test(n))) offenders.push(`${f}: ${n}`);
        }
      }
    }
    assert.deepEqual(offenders, []);
  });
});

describe("SFB-08 footer categories follow dashboard edits immediately and only list shoppable categories", () => {
  it("chrome cache is expired after category/product writes", () => {
    assert.match(read("lib/storefront/chrome-data.ts"), /export function withStorefrontChromeRefresh/);
    for (const f of ["app/api/dashboard/categories/route.ts", "app/api/dashboard/categories/[id]/route.ts", "app/api/dashboard/products/route.ts", "app/api/dashboard/products/[id]/route.ts", "app/api/dashboard/products/bulk/route.ts"]) {
      assert.match(read(f), /withStorefrontChromeRefresh\(/, f);
    }
  });
  it("footer list excludes categories without a visible product", () => {
    assert.match(read("lib/storefront/chrome-data.ts"), /products: \{ some: \{ tenantId, isActive: true, archivedAt: null \} \}/);
  });
  it("the wrapper never throws outside the Next runtime and only refreshes on 2xx", async () => {
    const { withStorefrontChromeRefresh } = await import("../../lib/storefront/chrome-data");
    const mk = (status: number) => withStorefrontChromeRefresh(async () => new Response("{}", { status }));
    const req = new Request("http://x.test/api", { headers: { "x-tenant-id": "t1" } }) as never;
    assert.equal((await mk(200)(req)).status, 200);
    assert.equal((await mk(409)(req)).status, 409);
  });
});

describe("SFB-09 no client component bundles prisma/auth-db (customer /profile crashed with 'PrismaClient is unable to run in this browser')", () => {
  it("OrderHistorySection imports the client-safe split, the server half re-exports it", () => {
    assert.match(read("components/storefront/profile/OrderHistorySection.tsx"), /@\/lib\/profile\/orders-shared/);
    assert.doesNotMatch(read("lib/profile/orders-shared.ts"), /from "@[\/]lib[\/](auth-db|prisma)"/);
    assert.match(read("lib/profile/orders.ts"), /export \* from "\.\/orders-shared"/);
  });
  it("no 'use client' module transitively imports lib/prisma, lib/auth-db or other server-only modules (server actions are the boundary)", async () => {
    const { readdirSync, existsSync } = await import("node:fs");
    const path = await import("node:path");
    const exists = (b: string) => [".tsx", ".ts", "/index.tsx", "/index.ts"].map((x) => b + x).find((p) => existsSync(p)) ?? null;
    const resolve = (from: string, spec: string) => (spec.startsWith("@/") ? exists(spec.slice(2)) : spec.startsWith(".") ? exists(path.posix.join(path.posix.dirname(from), spec)) : null);
    const head = (s: string) => s.slice(0, 800);
    const isClient = (s: string) => /^\s*(\/\/.*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(head(s));
    const isAction = (s: string) => /^\s*(\/\/.*\n|\/\*[\s\S]*?\*\/\s*)*["']use server["']/.test(head(s));
    const BAD = /^(lib\/prisma|lib\/auth-db|lib\/auth\/tenant-auth|lib\/resend)\.tsx?$/;
    const walk = (d: string, o: string[] = []): string[] => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = path.posix.join(d, e.name); if (e.isDirectory()) walk(p, o); else if (/\.tsx?$/.test(e.name)) o.push(p); } return o; };
    const files = walk("components").concat(walk("app").filter((f) => !f.startsWith("app/api")));
    const offenders: string[] = [];
    for (const f of files) {
      if (!isClient(read(f))) continue;
      const seen = new Set<string>();
      const visit = (g: string, trail: string[]): void => {
        if (seen.has(g)) return;
        seen.add(g);
        const t = read(g);
        if (g !== f && isAction(t)) return;
        if (BAD.test(g)) { offenders.push(`${f} => ${[...trail, g].join(" -> ")}`); return; }
        for (const m of t.matchAll(/import\s+(?!type\b)([^;]*?)from\s+["']([^"']+)["']/g)) {
          const names = m[1].trim();
          if (/^\{[^}]*\}$/.test(names) && names.slice(1, -1).split(",").every((x) => !x.trim() || /^\s*type\s/.test(x))) continue;
          const r = resolve(g, m[2]);
          if (r) visit(r, [...trail, g]);
        }
      };
      visit(f, []);
    }
    assert.deepEqual(offenders, []);
  });
});

describe("SFB-10 used/expired invite links, local https links, Stripe time bound", () => {
  it("accept-invite exposes a read-only link status and the page shows 'already been used' with a sign-in link", () => {
    const api = read("app/api/dashboard/staff/accept-invite/route.ts");
    assert.match(api, /export const GET = withErrorHandling\(statusHandler\)/);
    for (const s of ["used", "expired", "cancelled", "invalid", "valid"]) assert.ok(api.includes(`respond("${s}")`), s);
    const page = read("app/(dashboard)/dashboard/accept-invite/page.tsx");
    assert.match(page, /used: {[^}]*title: "This invitation has already been used"/);
    assert.match(page, /href="\/dashboard\/login"/);
  });
  it("schemeFor: http for localhost roots even in production, https for real domains", async () => {
    const { schemeFor } = await import("../../lib/tenant-host");
    assert.equal(schemeFor("localhost:3300", { NODE_ENV: "production" } as never), "http");
    assert.equal(schemeFor("shop.localhost:3300", { NODE_ENV: "production" } as never), "http");
    assert.equal(schemeFor("agrosphere.com", { NODE_ENV: "production" } as never), "https");
    assert.equal(schemeFor("agrosphere.com", { NODE_ENV: "development" } as never), "http");
  });
  it("invite, resend, verification, customers and home links use it", () => {
    for (const f of ["app/api/dashboard/staff/invite/route.ts", "app/api/dashboard/staff/invite/[id]/resend/route.ts", "lib/email-verification.ts", "app/api/dashboard/customers/route.ts", "app/(dashboard)/dashboard/page.tsx"]) assert.match(read(f), /schemeFor\(/, f);
  });
  it("the Stripe client bounds each call to 6 s with one retry", () => {
    assert.match(read("lib/stripe/client.ts"), /maxNetworkRetries: 1, timeout: 6000/);
  });
});
