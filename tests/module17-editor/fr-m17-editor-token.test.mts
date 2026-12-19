// Module 17 step 5: editor token signing / expiry / tamper / domain separation / edge parity / editor-canvas guard (no DB).
import { test } from "node:test";
import assert from "node:assert/strict";
import { signEditorToken, verifyEditorToken, verifyEditorSession, EDITOR_COOKIE_OPTIONS, EDITOR_COOKIE_NAME } from "../../lib/cms/editor-token";
import { verifyEditorTokenEdge } from "../../lib/cms/editor-token-edge";
import { signPreviewToken, verifyPreviewToken, PREVIEW_COOKIE_NAME } from "../../lib/cms/preview-token";
import { assertNotEditorMutation } from "../../lib/cms/editor-guard";

const NOW = 1_800_000_000_000;

test("round trip and payload", () => {
  const t = signEditorToken("T1", "U1", 3, NOW);
  assert.deepEqual(verifyEditorToken(t, NOW), { tenantId: "T1", userId: "U1", sessionVersion: 3, exp: NOW / 1000 + 3600 });
});
test("expiry (60 min cap, even if a longer ttl is requested)", () => {
  const t = signEditorToken("T1", "U1", 0, NOW, 99999);
  assert.ok(verifyEditorToken(t, NOW + 3599_000));
  assert.equal(verifyEditorToken(t, NOW + 3600_000), null);
});
test("tamper: payload, signature, garbage", () => {
  const t = signEditorToken("T1", "U1", 0, NOW);
  const [p, s] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ tenantId: "T2", userId: "U1", sessionVersion: 0, exp: NOW / 1000 + 3600 })).toString("base64url");
  assert.equal(verifyEditorToken(`${forged}.${s}`, NOW), null);
  assert.equal(verifyEditorToken(`${p}.${s.slice(0, -2)}AA`, NOW), null);
  for (const g of ["", "x", ".", "a.b", undefined, null, "x".repeat(900)]) assert.equal(verifyEditorToken(g as never, NOW), null);
});
test("separate cookie name and signing domain from the preview token", () => {
  assert.notEqual(EDITOR_COOKIE_NAME, PREVIEW_COOKIE_NAME);
  const e = signEditorToken("T1", "U1", 0, NOW);
  const p = signPreviewToken("T1", NOW);
  assert.equal(verifyPreviewToken(e, NOW), null);
  assert.equal(verifyEditorToken(p, NOW), null);
  // a preview-signed MAC over an editor payload does not verify either
  const [pay] = e.split(".");
  assert.equal(verifyEditorToken(`${pay}.${p.split(".")[1]}`, NOW), null);
});
test("cookie attributes", () => {
  assert.deepEqual({ ...EDITOR_COOKIE_OPTIONS, secure: undefined }, { httpOnly: true, sameSite: "lax", secure: undefined, path: "/", maxAge: 3600 });
  assert.ok(!("domain" in EDITOR_COOKIE_OPTIONS));
});
test("edge verifier agrees with node verifier", async () => {
  const t = signEditorToken("T1", "U1", 7, NOW);
  assert.deepEqual(await verifyEditorTokenEdge(t, NOW), verifyEditorToken(t, NOW));
  assert.equal(await verifyEditorTokenEdge(t, NOW + 3600_000), null);
  const [p, s] = t.split(".");
  assert.equal(await verifyEditorTokenEdge(`${p}.${s.slice(0, -2)}AA`, NOW), null);
  assert.equal(await verifyEditorTokenEdge(signPreviewToken("T1", NOW), NOW), null);
  assert.equal(await verifyEditorTokenEdge("junk", NOW), null);
});
test("cross-tenant token is rejected before any DB access", async () => {
  const t = signEditorToken("T1", "U1", 0);
  assert.equal(await verifyEditorSession("T2", t), null);
  assert.equal(await verifyEditorSession("T1", "garbage"), null);
});
test("assertNotEditorMutation keys on Sec-Fetch-Dest / X-Editor-Canvas, not the cookie", () => {
  const mk = (method: string, h: Record<string, string>) => new Request("http://a.localhost/api/cart", { method, headers: h });
  assert.equal(assertNotEditorMutation(mk("POST", { cookie: `${EDITOR_COOKIE_NAME}=x` })), null);
  assert.equal(assertNotEditorMutation(mk("POST", { "sec-fetch-dest": "iframe" }))?.status, 403);
  assert.equal(assertNotEditorMutation(mk("DELETE", { "x-editor-canvas": "1" }))?.status, 403);
  assert.equal(assertNotEditorMutation(mk("GET", { "sec-fetch-dest": "iframe" })), null);
  assert.equal(assertNotEditorMutation(mk("POST", { "sec-fetch-dest": "document" })), null);
});
