// Public status feed: shape, no PII, incidents + warning/critical announcements. Run: npx tsx --env-file=.env.local tests/superadmin/superadmin-a-status-feed.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildPlatformStatus } from "../../lib/status-page";

describe("status feed", () => {
  it("builds overall + announcements + incidents with only public fields", () => {
    const now = new Date();
    const s = buildPlatformStatus([{ checkType: "checkout", lastResult: "fail", consecutiveFails: 3, lastCheckedAt: now }], [{ id: "a", title: "t", body: "b", severity: "warning" }], now, [{ severity: "sev1", status: "open", title: "Down", startedAt: now.toISOString() }]);
    assert.equal(s.overall, "outage");
    assert.equal(s.incidents.length, 1);
    assert.deepEqual(Object.keys(s.incidents[0]).sort(), ["severity", "startedAt", "status", "title"]);
  });
  it("route is GET-only, cacheable, sets no cookie", async () => {
    const mod = await import("../../app/api/status/route");
    assert.equal(Object.keys(mod).filter((k) => ["POST", "PUT", "PATCH", "DELETE"].includes(k)).length, 0);
    const r = await (mod.GET as (r: Request) => Promise<Response>)(new Request("http://x/api/status"));
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control") ?? "", /public/);
    assert.equal(r.headers.get("set-cookie"), null);
    const j = await r.json();
    assert.ok(["operational", "degraded", "outage", "unknown"].includes(j.overall));
    assert.ok(Array.isArray(j.incidents));
  });
});

describe("status page rendering", () => {
  it("renders incidents and warning announcements", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const React = await import("react");
    const { PlatformStatusView } = await import("../../components/marketing/PlatformStatusView");
    const now = new Date();
    const st = buildPlatformStatus([], [{ id: "a", title: "Heads up", body: "Slow emails", severity: "warning" }], now, [{ severity: "sev2", status: "open", title: "Chat degraded", startedAt: now.toISOString() }]);
    const html = renderToStaticMarkup(React.createElement(PlatformStatusView, { status: st }));
    assert.match(html, /Chat degraded/);
    assert.match(html, /Heads up/);
    assert.match(html, /data-severity="warning"/);
  });
});
