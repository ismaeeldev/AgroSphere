// F-3907: platform-owner mail links. No dead localhost link when the host is unset; the new-application mail carries a review link.
// No database is used; the module imports lib/resend, so the file is named *-db per the suite convention.
// Run: npx tsx --env-file=.env.local tests/checkout-payments/fr-f3907-platform-mail-db.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";

const { platformReviewUrl, render } = await import("../../lib/notifications/platform");

test("F-3907: review link uses PLATFORM_HOST, else admin.<ROOT_DOMAIN>, and is null when neither is set", () => {
  const saved = { P: process.env.PLATFORM_HOST, R: process.env.ROOT_DOMAIN };
  try {
    delete process.env.PLATFORM_HOST;
    delete process.env.ROOT_DOMAIN;
    assert.equal(platformReviewUrl("/x"), null, "no host configured -> no link (not localhost:3000)");
    process.env.ROOT_DOMAIN = "agrosphere.example.test";
    assert.equal(platformReviewUrl("/x"), "https://admin.agrosphere.example.test/x");
    process.env.PLATFORM_HOST = "ops.example.test";
    assert.equal(platformReviewUrl("/x"), "https://ops.example.test/x");
    process.env.PLATFORM_HOST = "localhost:3301";
    assert.equal(platformReviewUrl("/x"), "http://localhost:3301/x", "local hosts use http");
  } finally {
    if (saved.P === undefined) delete process.env.PLATFORM_HOST; else process.env.PLATFORM_HOST = saved.P;
    if (saved.R === undefined) delete process.env.ROOT_DOMAIN; else process.env.ROOT_DOMAIN = saved.R;
  }
});

test("F-3907: new_application mail links to the tenant review page when the host is known", () => {
  const saved = process.env.PLATFORM_HOST;
  try {
    process.env.PLATFORM_HOST = "ops.example.test";
    const withLink = render({ type: "new_application", companyName: "Acme", subdomain: "acme", ownerName: "A", ownerEmail: "a@x.test", plan: "standard", tenantId: "ten_123" });
    assert.match(withLink.html, /href="https:\/\/ops\.example\.test\/super-admin\/tenants\/ten_123"/);
    const noId = render({ type: "new_application", companyName: "Acme", subdomain: "acme", ownerName: "A", ownerEmail: "a@x.test", plan: "standard" });
    assert.doesNotMatch(noId.html, /href=/, "no tenant id -> no link");
  } finally {
    if (saved === undefined) delete process.env.PLATFORM_HOST; else process.env.PLATFORM_HOST = saved;
  }
});

test("F-3907: overdue mail with no host says so instead of linking to a dead host", () => {
  const saved = { P: process.env.PLATFORM_HOST, R: process.env.ROOT_DOMAIN };
  try {
    delete process.env.PLATFORM_HOST;
    delete process.env.ROOT_DOMAIN;
    const r = render({ type: "overdue_application", tenantId: "ten_9", companyName: "Acme", subdomain: "acme", businessDaysPending: 6 });
    assert.doesNotMatch(r.html, /localhost/);
    assert.match(r.html, /PLATFORM_HOST is not configured/);
  } finally {
    if (saved.P === undefined) delete process.env.PLATFORM_HOST; else process.env.PLATFORM_HOST = saved.P;
    if (saved.R === undefined) delete process.env.ROOT_DOMAIN; else process.env.ROOT_DOMAIN = saved.R;
  }
});
