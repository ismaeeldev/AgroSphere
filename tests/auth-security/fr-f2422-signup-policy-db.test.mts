// F-2422 / F-2423: customer signup applies the password policy before any work, and has a per-IP budget before hashing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("weak passwords are refused by the real route", async () => {
  const { NextRequest } = await import("next/server");
  const route = await import("../../app/api/customer/signup/route");
  const post = (password: string, email = "jo.farmer@f2422.invalid") => route.POST(new NextRequest("http://x.localhost:3000/api/customer/signup", { method: "POST", headers: { "content-type": "application/json", origin: "http://x.localhost:3000", host: "x.localhost:3000" }, body: JSON.stringify({ name: "Jo", email, password }) }) as never);
  for (const [pw, email] of [["password123", undefined], ["aaaaaaaaaaaa", undefined], ["jo.farmer@f2422.invalid", undefined], ["short", undefined]] as const) {
    const r = await post(pw, email);
    assert.equal(r.status, 400, `${pw}: ${r.status}`);
  }
});
test("per-IP budget precedes hashing and writes", () => {
  const s = readFileSync(new URL("../../app/api/customer/signup/route.ts", import.meta.url), "utf8");
  const lim = s.indexOf("ratelimit:customer-signup-ip");
  assert.ok(lim > 0 && lim < s.indexOf("bcrypt.hash(password, 10)") && lim < s.indexOf("tx.user.create"));
  assert.ok(s.indexOf("checkNewPasswordPolicy(password, email)") < lim);
});
