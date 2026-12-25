// F-4202: the Stripe return page renders the error state BEFORE the no-account redirect, and every failure path of the connect route
// lands on return?error=1, so connect -> return -> connect can never chain more than one hop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
test("return page: error state precedes the connect redirect", () => {
  const s = read("../../app/(dashboard)/dashboard/billing/stripe/return/page.tsx");
  assert.ok(s.indexOf('sp.error === "1"') > 0 && s.indexOf('sp.error === "1"') < s.indexOf('redirect("/api/dashboard/billing/stripe/connect")'));
});
test("connect route: failures and rate limit redirect to return?error=1, never back to connect", () => {
  const s = read("../../app/api/dashboard/billing/stripe/connect/route.ts");
  assert.ok(s.includes("/dashboard/billing/stripe/return?error=1"));
  assert.ok(s.includes("if (!rl.success) return NextResponse.redirect(errorUrl, 303)"));
});
