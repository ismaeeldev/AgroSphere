// The dev gallery 404s in production builds, so its fixtures are verified here: the server-safe components render real
// markup for every state (long text, unknown signal, empty timeline) without throwing. Run: npx tsx tests/superadmin/superadmin-d-gallery.test.mts
import assert from "node:assert/strict";
import fs from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Timeline } from "../../components/platform/ui/Timeline";
import { TenantHealthCard } from "../../components/platform/ui/TenantHealthCard";

const h = renderToStaticMarkup(React.createElement(TenantHealthCard, { name: "A very long tenant name ".repeat(5), signals: [
  { label: "Subscription", value: "Active", state: "ok" }, { label: "Last order", value: "9 days ago", state: "warn" },
  { label: "Failed payments", value: "3", state: "bad" }, { label: "Storage", value: "Not measured", state: "unknown" } ] }));
assert.match(h, /Critical/, "worst state wins");
assert.match(h, /No data/, "unknown is stated in text, not shown as healthy");
assert.match(h, /<h2/, "heading level h2 (no skipped level under the page h1)");
const allUnknown = renderToStaticMarkup(React.createElement(TenantHealthCard, { name: "X", signals: [{ label: "A", value: "-", state: "unknown" }] }));
assert.match(allUnknown, /No data/);
assert.doesNotMatch(allUnknown, />Healthy</, "no fabricated healthy status");

const t = renderToStaticMarkup(React.createElement(Timeline, { entries: [{ id: "1", at: "2026-11-17T09:12:00Z", title: "Tenant suspended", actor: "a@b.test", tone: "danger", detail: "Reason" }] }));
assert.match(t, /<time dateTime="2026-11-17T09:12:00Z"/);
assert.match(renderToStaticMarkup(React.createElement(Timeline, { entries: [] })), /No events recorded/);

const page = fs.readFileSync("app/(platform)/super-admin/dev-gallery/page.tsx", "utf8");
for (const k of ["KpiCard", "TenantHealthCard", "Timeline", "Banner", "EmptyState", "StatusBadge"]) assert.ok(page.includes(k), `gallery shows ${k}`);
assert.match(page, /NODE_ENV === "production"\) notFound\(\)/);
console.log("superadmin-d-gallery: all assertions passed");
process.exit(0);
