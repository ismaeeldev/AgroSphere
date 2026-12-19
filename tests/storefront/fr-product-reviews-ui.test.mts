// Product page reviews (display side): exact star fill, honest counts, a working sign-in link, and the "held for approval" flag reaches the client.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";

const review = (id: string, rating: number) => ({ id, rating, body: "Worked well on my maize, easy to mix and no burn.", tenantResponse: null, createdAt: "2026-11-01T00:00:00.000Z", author: "Asha K." });

async function render(props: Record<string, unknown>) {
  const { ProductReviews } = await import("../../components/storefront/reviews/ProductReviews.tsx");
  // React's server output separates adjacent text pieces with <!-- --> markers; strip them so text can be matched as a user reads it.
  return renderToString(h(ProductReviews as never, { productId: "p1", ...props } as never)).replace(/<!-- -->/g, "");
}

test("a 4.5 average fills 90% of the star row (not five full stars)", async () => {
  const html = await render({ reviews: [review("a", 4), review("b", 5)], count: 2, average: 4.5, state: "none" });
  assert.match(html, /aria-label="4\.5 out of 5 stars"/);
  assert.match(html, /style="width:90%"/);
  assert.doesNotMatch(html, /aria-label="4\.5 out of 5 stars"[^]*style="width:100%"[^]*Rating breakdown/);
});

test("a whole-number review keeps its exact fill (4 stars = 80%)", async () => {
  const html = await render({ reviews: [review("a", 4)], count: 1, average: 4, state: "none" });
  assert.match(html, /aria-label="4 out of 5 stars"/);
  assert.match(html, /style="width:80%"/);
});

test("when more reviews exist than are listed, the page says so", async () => {
  const html = await render({ reviews: [review("a", 5), review("b", 4)], count: 120, average: 4.5, state: "none" });
  assert.match(html, /Showing the latest 2 of 120 reviews/);
  assert.doesNotMatch(html, /Rating breakdown/, "the breakdown is only exact when every review is loaded");
});

test("no note and a full breakdown when every review is listed", async () => {
  const html = await render({ reviews: [review("a", 5), review("b", 4)], count: 2, average: 4.5, state: "none" });
  assert.doesNotMatch(html, /Showing the latest/);
  assert.match(html, /Rating breakdown/);
});

test("a visitor who is not signed in gets a real Sign in link that returns to the reviews", async () => {
  const href = "/login?returnTo=" + encodeURIComponent("/products/x-p1#reviews-heading");
  const html = await render({ reviews: [], count: 0, average: null, state: "sign_in", signInHref: href });
  assert.ok(html.includes(`href="${href.replace(/&/g, "&amp;")}"`), "link target");
  assert.match(html, />Sign in<\/a>/);
  assert.match(html, /No customer reviews yet/);
  const { isValidRedirectTarget } = await import("../../lib/redirect-validation.ts");
  assert.equal(isValidRedirectTarget(decodeURIComponent(href.split("returnTo=")[1])), true, "the return address passes the open-redirect check");
});

test("the held-for-approval flag is returned by the service and the API route and used by the form", () => {
  assert.match(readFileSync("lib/reviews/storefront.ts", "utf8"), /kind: "created", id: created\.id, held: hold/);
  assert.match(readFileSync("app/api/storefront/products/[id]/reviews/route.ts", "utf8"), /held: r\.held/);
  const form = readFileSync("components/storefront/reviews/ReviewForm.tsx", "utf8");
  assert.match(form, /data\?\.held === true/);
  assert.match(form, /will appear once the store approves it/);
});

test("the star picker supports arrow keys with a single tab stop", () => {
  const form = readFileSync("components/storefront/reviews/ReviewForm.tsx", "utf8");
  assert.match(form, /ArrowRight/);
  assert.match(form, /tabIndex=\{rating === n \|\| \(rating === 0 && n === 1\) \? 0 : -1\}/);
});
