// Demo store chat rules: wiring and order of checks (fast, no DB).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isDemoTenantSubdomain } from "../../lib/diagnosis/demo-limit.ts";
import { parseNdjson } from "../../components/storefront/chatbot/stream-client.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("demo detection and constants", () => {
  assert.equal(isDemoTenantSubdomain("demo"), true);
  for (const s of ["acme", "Demo", "", null]) assert.equal(isDemoTenantSubdomain(s), false);
  const m = read("lib/ai/chat/demo-limit.ts");
  assert.match(m, /DEMO_CHAT_LIMIT = 10/);
  assert.match(m, /Please sign in or create a free account to try the assistant on the demo store\./);
  assert.match(m, /You have used your 10 free demo messages\. Demo accounts get 10 messages each\./);
  assert.match(m, /ON CONFLICT \("tenantId", "userId"\) DO UPDATE/);
  assert.match(m, /WHERE "DemoChatUse"\."used" < /);
  assert.match(m, /GREATEST\("used" - 1, 0\)/);
});

test("POST /api/chat: 401 before body/claim, claim before the pipeline, release on rejection", () => {
  const r = read("app/api/chat/route.ts");
  const i401 = r.indexOf('"sign_in_required"'), iBody = r.indexOf("readBodyCapped(req"), iClaim = r.indexOf("claimDemoChatMessage(ctx"), iRun = r.indexOf("runChatWithAgent(deps");
  assert.ok(i401 > 0 && i401 < iBody && iBody < iClaim && iClaim < iRun);
  assert.match(r, /status: 401/);
  assert.match(r, /"demo_credit_exhausted"[\s\S]{0,260}status: 403/);
  assert.match(r, /used: DEMO_CHAT_LIMIT, limit: DEMO_CHAT_LIMIT/);
  const iRej = r.indexOf('if (result.kind === "rejected")');
  assert.ok(r.indexOf("await releaseDemo()", iRej) > iRej);
  assert.match(r, /demoUsed: used, demoLimit: DEMO_CHAT_LIMIT/);
  assert.match(r, /if \(!delivered\) await releaseDemoChatMessage/);
});

test("session route: anonymous demo gets no rows; POST 401 first; DELETE untouched; demo key only on demo", () => {
  const s = read("app/api/chat/session/route.ts");
  const iGet = s.indexOf("async function GETImpl");
  assert.ok(s.indexOf("demo: { signedIn: false, used: null", iGet) < s.indexOf("getLatestSession(", iGet));
  const iPost = s.indexOf("async function postHandler");
  assert.ok(s.indexOf('"sign_in_required"', iPost) < s.indexOf("acknowledgeDisclaimer(", iPost));
  assert.match(s, /\.\.\.\(demo \? \{ demo: \{ signedIn: true/);
  const iDel = s.indexOf("async function deleteHandler");
  assert.ok(!/demo/i.test(s.slice(iDel)));
});

test("stream-client passes demoUsed/demoLimit only when finite numbers", () => {
  const ev = (o: object) => parseNdjson(JSON.stringify(o) + "\n").events[0];
  assert.deepEqual(ev({ t: "done", demoUsed: 3, demoLimit: 10 }), { t: "done", demoUsed: 3, demoLimit: 10 });
  assert.deepEqual(ev({ t: "done", demoUsed: "3", demoLimit: 10 }), { t: "done" });
  assert.deepEqual(ev({ t: "done" }), { t: "done" });
});

test("provision wipe and migration", () => {
  const p = read("lib/demo/provision.ts");
  assert.ok(p.indexOf("demoChatUse.deleteMany") > 0 && p.indexOf("demoChatUse.deleteMany") < p.indexOf("tx.user.deleteMany"));
  const m = read("prisma/migrations/20261205000200_demo_chat_use/migration.sql");
  assert.match(m, /FORCE ROW LEVEL SECURITY/);
  assert.match(m, /UNIQUE INDEX "DemoChatUse_tenantId_userId_key"/);
  assert.match(m, /GRANT SELECT, INSERT, UPDATE, DELETE ON "DemoChatUse" TO app_user/);
});
