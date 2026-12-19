// F-3309 / F-2716: the per-IP ceiling holds even when every request is a fresh identity, in separate buckets for chat and session creation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkIpCeiling, IP_CHAT_PER_HOUR, IP_SESSION_PER_HOUR } from "../../lib/ai/byok/visitor-limits";
import { createMemoryStore } from "../../lib/rate-limit/store";
test("chat: the 121st request from one IP is refused, another IP and another tenant are not", async () => {
  const store = createMemoryStore();
  let ok = 0;
  for (let i = 0; i < IP_CHAT_PER_HOUR + 20; i++) if ((await checkIpCeiling({ tenantId: "t", ip: "9.9.9.9", bucket: "chat", store })).allowed) ok++;
  assert.equal(ok, IP_CHAT_PER_HOUR);
  const blocked = await checkIpCeiling({ tenantId: "t", ip: "9.9.9.9", bucket: "chat", store });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
  assert.equal((await checkIpCeiling({ tenantId: "t", ip: "8.8.8.8", bucket: "chat", store })).allowed, true);
  assert.equal((await checkIpCeiling({ tenantId: "other", ip: "9.9.9.9", bucket: "chat", store })).allowed, true);
});
test("session creation has its own bucket and limit", async () => {
  const store = createMemoryStore();
  let ok = 0;
  for (let i = 0; i < IP_SESSION_PER_HOUR + 10; i++) if ((await checkIpCeiling({ tenantId: "t", ip: "7.7.7.7", bucket: "session", store })).allowed) ok++;
  assert.equal(ok, IP_SESSION_PER_HOUR);
  assert.equal((await checkIpCeiling({ tenantId: "t", ip: "7.7.7.7", bucket: "chat", store })).allowed, true);
});
test("both routes call it", () => {
  const c = readFileSync(new URL("../../app/api/chat/route.ts", import.meta.url), "utf8");
  const s = readFileSync(new URL("../../app/api/chat/session/route.ts", import.meta.url), "utf8");
  assert.ok(c.includes("checkIpCeiling") && s.includes("checkIpCeiling"));
});
