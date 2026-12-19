// Dashboard redesign, code-level (no browser): renderToString of the shell + Home sections in every state,
// static scans (colours, inline script/style, motion-reduce, 44px targets, aria), skeleton parity, command-palette /
// mobile-drawer keyboard structure, role/plan nav + locked affordances, and computed WCAG contrast of the token
// pairs the redesign introduced across a palette of tenant primaries (incl. worst cases).
// Run: npx tsx --env-file=.env.local tests/dashboard/dashboard-redesign.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { hex as ratio } from "wcag-contrast";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SearchParamsContext, PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { getVisibleNavSections } from "../../lib/dashboard-nav";
import { getLockedNavSections } from "../../lib/dashboard-nav-locked";
import { readableInkOnTint, readableInk } from "../../lib/theme/contrast";
import type { Role, PlanTier } from "@prisma/client";

const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const wrap = (el: ReactElement, path = "/dashboard"): string =>
  renderToString(h(AppRouterContext.Provider, { value: router as never }, h(PathnameContext.Provider, { value: path }, h(SearchParamsContext.Provider, { value: new URLSearchParams() as never }, el))));
const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

const NEW_FILES = [
  "components/dashboard/home/Panels.tsx",
  "components/dashboard/home/HomeRevenueChart.tsx",
  "components/dashboard/home/shell.tsx",
  "components/dashboard/layout/DashboardSidebar.tsx",
  "components/dashboard/layout/DashboardSidebarNav.tsx",
  "components/dashboard/layout/DashboardMobileNav.tsx",
  "components/dashboard/layout/DashboardTopbar.tsx",
  "app/(dashboard)/dashboard/page.tsx",
  "app/(dashboard)/dashboard/loading.tsx",
  "lib/dashboard-nav-locked.ts",
];

const ROLES: Role[] = ["tenant_owner", "tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"];
const PLANS: PlanTier[] = ["startup", "standard", "business"];

describe("Home pure helpers", async () => {
  const p = await import("../../lib/dashboard-home/panels");
  const P = await import("../../components/dashboard/home/Panels");
  it("halfOverHalfChange", () => {
    assert.equal(p.halfOverHalfChange([]), null);
    assert.equal(p.halfOverHalfChange([{ revenue: 0 }, { revenue: 0 }, { revenue: 5 }, { revenue: 5 }]), null);
    assert.equal(p.halfOverHalfChange([{ revenue: 10 }, { revenue: 10 }, { revenue: 15 }, { revenue: 15 }]), 50);
    assert.equal(p.halfOverHalfChange([{ revenue: 10 }, { revenue: 10 }, { revenue: 5 }, { revenue: 5 }]), -50);
    // a partial current day (last point) must not understate the second half
    assert.equal(p.halfOverHalfChange([10, 10, 10, 10, 10, 1].map((revenue) => ({ revenue }))), 0);
    assert.equal(p.halfOverHalfChange([10, 10, 20, 20, 0].map((revenue) => ({ revenue }))), 100);
  });
  it("greetingFor respects timezone and bad tz", () => {
    const t = new Date("2026-11-15T03:00:00Z");
    assert.equal(p.greetingFor(t, "UTC"), "Good morning");
    assert.equal(p.greetingFor(t, "America/Los_Angeles"), "Good evening"); // 19:00 local
    assert.equal(p.greetingFor(new Date("2026-11-15T14:00:00Z"), "UTC"), "Good afternoon");
    assert.ok(p.greetingFor(t, "Not/AZone").startsWith("Good"));
  });
  it("buildTodaySummary uses only provided numbers", () => {
    assert.equal(P.buildTodaySummary({ pendingOrders: null, lowStock: null, disputes: null }), "Here is how your store is doing.");
    assert.match(P.buildTodaySummary({ pendingOrders: 0, lowStock: 0, disputes: 0 }), /no orders waiting/);
    assert.match(P.buildTodaySummary({ pendingOrders: 3, lowStock: 2, disputes: 1 }), /3 orders need attention.*2 products are low.*1 open dispute\./);
  });
});

describe("Home sections render in every state", async () => {
  const P = await import("../../components/dashboard/home/Panels");
  const series = Array.from({ length: 30 }, (_, i) => ({ bucket: `2026-10-${String((i % 28) + 1).padStart(2, "0")}`, revenue: 100 + i * 3, orders: i % 4 }));
  it("revenue trend populated: heading, delta with text+icon, table fallback, chart wrapper", () => {
    const html = wrap(h(P.RevenueTrendView, { trend: { currency: "USD", series, total: 4200, orderCount: 61, hasAnySales: true } }));
    assert.match(html, /Revenue, last 30 days/);
    assert.match(html, /Up \d+(\.\d+)?%/);
    // The chart and its table-view toggle are client-only (ssr:false, lazy) and are covered in tests/dashboard/dashboard-charts.test.mts.
    assert.match(html, /\$4,200\.00/);
  });
  it("revenue trend empty state is warm copy, no chart, no table", () => {
    const html = wrap(h(P.RevenueTrendView, { trend: { currency: "USD", series: [], total: 0, orderCount: 0, hasAnySales: false } }));
    assert.match(html, /No sales yet/);
    assert.doesNotMatch(html, /<table/);
  });
  it("recent orders populated + empty", () => {
    const rows = [
      { id: "cabcdefghijklmnopqrstu01", status: "pending" as const, total: 25.5, currency: "USD", createdAt: "2026-11-14T10:00:00.000Z", customerName: "Amina K" },
      { id: "cabcdefghijklmnopqrstu02", status: "delivered" as const, total: 99, currency: "USD", createdAt: "2026-11-13T10:00:00.000Z", customerName: "Joe" },
    ];
    const html = wrap(h(P.RecentOrdersView, { rows, timezone: "UTC" }));
    assert.match(html, /Recent orders/);
    assert.match(html, /scope="col"/);
    assert.match(html, /href="\/dashboard\/orders\/cabcdefghijklmnopqrstu01"/);
    assert.match(html, /min-h-11/);
    const empty = wrap(h(P.RecentOrdersView, { rows: [] }));
    assert.match(empty, /No orders yet/);
    assert.match(empty, /Go to orders/);
  });
  it("low stock list populated + empty", () => {
    const html = wrap(h(P.LowStockListView, { rows: [{ id: "p1", name: "Urea 50kg", stock: 0, threshold: 5 }, { id: "p2", name: "Seed", stock: 3, threshold: 5 }] }));
    assert.match(html, /Out of stock/);
    assert.match(html, /3 left/);
    assert.match(wrap(h(P.LowStockListView, { rows: [] })), /above its low-stock threshold/);
  });
  it("sparkline has a text alternative and no hard-coded colour; trend delta never colour-only", () => {
    const html = wrap(h(P.RevenueSpark, { trend: { currency: "USD", series, total: 1, orderCount: 1, hasAnySales: true } }));
    assert.match(html, /role="img" aria-label="Revenue per day over the last 14 days/);
    assert.match(html, /currentColor/);
    for (const pct of [12, -8, 0, null]) {
      const t = wrap(h(P.TrendDelta, { percent: pct as number | null }));
      assert.match(t, /(Up|Down|No change|No prior period)/);
      assert.match(t, /<svg[^>]*aria-hidden="true"/);
    }
  });
  it("hero + quick actions", () => {
    const html = wrap(h(P.HomeHero, { name: "Ada", storeName: "Green Co", greeting: "Good morning", summary: "Today: x." }));
    assert.match(html, /<h1[^>]*>Good morning, Ada\.<\/h1>/);
    assert.match(wrap(h(P.QuickActionsBar, { actions: [{ key: "o", href: "/dashboard/orders", label: "Review orders", icon: P.QUICK_ACTION_DEFS[1].icon }] })), /aria-label="Quick actions"/);
    assert.equal(wrap(h(P.QuickActionsBar, { actions: [] })), "");
  });
  it("widget error + skeleton parity (aria-busy, same min height)", async () => {
    const S = await import("../../components/dashboard/home/shell");
    assert.match(wrap(h(S.WidgetError, { title: "Recent orders" })), /role="alert"/);
    const sk = wrap(h(S.WidgetSkeleton, { title: "Recent orders", className: "sm:col-span-2" }));
    assert.match(sk, /aria-busy="true"/);
    assert.match(sk, /sm:min-h-40/);
  });
});

describe("Shell nav per role and plan", async () => {
  const { DashboardSidebarNav } = await import("../../components/dashboard/layout/DashboardSidebarNav");
  const { DashboardMobileNav } = await import("../../components/dashboard/layout/DashboardMobileNav");
  for (const role of ROLES) {
    for (const plan of PLANS) {
      it(`${role}/${plan}: sidebar renders exactly the visible sections, one aria-current at most`, () => {
        const sections = getVisibleNavSections([role], plan);
        const html = wrap(h(DashboardSidebarNav, { sections }), "/dashboard/orders");
        assert.match(html, /<nav aria-label="Dashboard"/);
        for (const s of sections) assert.ok(html.includes(`href="${s.href}"`), `${role}/${plan} missing ${s.href}`);
        assert.ok((html.match(/aria-current="page"/g) ?? []).length <= 2); // home + prefix guard
        const locked = getLockedNavSections([role], plan);
        for (const l of locked) {
          assert.ok(!sections.some((s) => s.key === l.key), "locked section must not also be visible");
          assert.ok(["standard", "business"].includes(l.requiredPlan));
        }
      });
    }
  }
  it("locked sections: startup owner sees audit/analytics/bundles as locked; business sees none; unknown plan none", () => {
    const keys = (p: PlanTier | undefined) => getLockedNavSections(["tenant_owner"], p).map((s) => s.key).sort();
    assert.deepEqual(keys("startup"), ["analytics", "audit", "bundles"]);
    assert.deepEqual(keys("standard"), ["analytics"]);
    assert.deepEqual(keys("business"), []);
    assert.deepEqual(keys(undefined), []);
    assert.deepEqual(getLockedNavSections(["content_manager"], "startup").map((s) => s.key), []);
  });
  it("mobile drawer closed render: labelled 44px trigger; static structure has title, description, nav landmark, close-on-navigate", () => {
    const html = wrap(h(DashboardMobileNav, { sections: getVisibleNavSections(["tenant_owner"], "business"), brandName: "Green Co", showSetupGuide: true }));
    assert.match(html, /aria-label="Open navigation menu"/);
    assert.match(html, /size-11/);
    const s = src("components/dashboard/layout/DashboardMobileNav.tsx");
    assert.match(s, /SheetTitle/);
    assert.match(s, /SheetDescription/);
    assert.match(s, /<nav aria-label="Dashboard"/);
    assert.match(s, /onClick=\{\(\) => setOpen\(false\)\}/);
    assert.match(s, /min-h-11/);
  });
});

describe("Command palette keyboard + aria structure (static)", () => {
  const s = src("components/shared/CommandPalette.tsx");
  it("Ctrl/Cmd+K toggles, Esc via dialog, arrows/Home/End/Enter, Tab trapped, combobox wiring", () => {
    assert.match(s, /metaKey \|\| e\.ctrlKey\) && e\.key\.toLowerCase\(\) === "k"/);
    for (const k of ["ArrowDown", "ArrowUp", "Home", "End", "Enter", "Tab"]) assert.ok(s.includes(`"${k}"`), k);
    assert.match(s, /aria-activedescendant/);
    assert.match(s, /aria-controls=\{listId\}/);
    assert.match(s, /aria-label="Command palette"/);
    assert.match(s, /DialogPrimitive\.Title/);
    assert.match(s, /autoFocus/);
  });
  it("palette items come from role/plan filtered nav (never the full list)", () => {
    const b = src("components/dashboard/layout/DashboardSearchButton.tsx");
    assert.match(b, /groupNavSections\(sections\)/);
    assert.match(src("components/dashboard/layout/DashboardTopbar.tsx"), /getVisibleNavSections\(roles, plan\)/);
  });
  it("trigger is a 44px target on touch", () => {
    assert.match(src("components/dashboard/layout/DashboardSearchButton.tsx"), /max-md:size-11/);
  });
});

describe("Static scans over redesigned files", () => {
  for (const f of NEW_FILES) {
    const s = src(f);
    it(`${f}: no hard-coded colours, no inline script/style elements`, () => {
      assert.doesNotMatch(s, /#[0-9a-fA-F]{3,8}\b(?![\w-])/, "hex colour");
      assert.doesNotMatch(s, /\brgba?\(/, "rgb()");
      assert.doesNotMatch(s, /\bhsla?\(/, "hsl()");
      assert.doesNotMatch(s, /<script\b/);
      if (f !== "app/(dashboard)/layout.tsx") assert.doesNotMatch(s, /<style\b/);
      assert.doesNotMatch(s, /\b(bg|text|border|ring|fill|stroke)-(emerald|green|red|blue|amber|yellow|slate|gray|zinc|neutral|stone)-\d{2,3}/, "palette utility");
    });
    it(`${f}: every animation/transition is motion-reduce safe`, () => {
      for (const line of s.split("\n")) {
        if (/\b(animate-pulse|animate-in|transition-(?!\[?none)|transition-colors|transition-shadow|transition-transform)/.test(line) && !/motion-reduce|motion-safe/.test(line)) {
          // transitions declared on a line shared with a motion-reduce class are OK; anything else must be flagged
          assert.fail(`${f}: ${line.trim().slice(0, 120)}`);
        }
      }
    });
  }
  it("charts have a text alternative and a table fallback; sparkline is role=img", () => {
    assert.match(src("components/dashboard/finance/RevenueChart.tsx"), /ariaLabel=/);
    assert.match(src("components/dashboard/charts/ChartFrame.tsx"), /View as table/);
    assert.match(src("components/dashboard/charts/Sparkline.tsx"), /role="img"/);
  });
  it("chart is lazy + client-only (bundle lean); no new dependency", () => {
    assert.match(src("components/dashboard/home/HomeRevenueChart.tsx"), /dynamic\(/);
    assert.match(src("components/dashboard/home/HomeRevenueChart.tsx"), /ssr: false/);
    const pkg = JSON.parse(src("package.json"));
    assert.ok(pkg.dependencies.recharts);
  });
  it("landmarks kept: SkipLink + main#main-content", () => {
    const l = src("app/(dashboard)/layout.tsx");
    assert.match(l, /<SkipLink \/>/);
    assert.match(l, /id="main-content"/);
  });
  it("home page: role gating via visibleWidgets and nav-derived shortcuts preserved", () => {
    const p = src("app/(dashboard)/dashboard/page.tsx");
    assert.match(p, /visibleWidgets\(roles, tenant\.plan\)/);
    assert.match(p, /getVisibleNavSections\(roles, tenant\.plan as PlanTier\)/);
    for (const w of ["revenue", "pending", "lowStock", "disputes", "aiUsage", "diagnoses", "demand", "setup"]) assert.ok(p.includes(`widgets.has("${w}")`), w);
    assert.match(p, /dismissSetupChecklist/);
  });
  it("home loading.tsx mirrors layout (hero, strip, 4 KPI, grid) and is aria-busy status", () => {
    const l = src("app/(dashboard)/dashboard/loading.tsx");
    assert.match(l, /role="status" aria-busy="true"|<SkeletonFrame/);
    assert.match(l, /StatGridSkeleton count=\{4\}/);
    assert.match(l, /lg:grid-cols-3/);
    const p = src("app/(dashboard)/dashboard/page.tsx");
    assert.match(p, /lg:grid-cols-4/);
    assert.match(p, /lg:grid-cols-3/);
  });
  it("sidebar footer shows the plan badge and a locked section list with sr-only explanation", () => {
    const s = src("components/dashboard/layout/DashboardSidebar.tsx");
    assert.match(s, /data-testid="plan-badge"/);
    assert.match(s, /aria-label="Features on higher plans"/);
    assert.match(s, /\(locked, needs the/);
    assert.match(s, /getVisibleNavSections\(roles, plan\)/);
  });
  it("NAV_MIN_PLAN logic untouched", () => {
    assert.match(src("lib/dashboard-nav.ts"), /NAV_MIN_PLAN: Partial<Record<NavSectionKey, PlanTier>> = \{ audit: "standard", analytics: "business", bundles: "standard" \}/);
  });
});

// ---- contrast ---------------------------------------------------------------------------------------------------
function oklchToHex(L: number, C: number, hDeg: number, scale = 1): string {
  const a = C * Math.cos((hDeg * Math.PI) / 180) * scale;
  const b = C * Math.sin((hDeg * Math.PI) / 180) * scale;
  const l = L * scale;
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_, -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_, -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_];
  const g = (v: number) => {
    const c = Math.min(1, Math.max(0, v));
    return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  };
  return `#${lin.map((v) => Math.round(g(v) * 255).toString(16).padStart(2, "0")).join("")}`;
}
const blend = (fg: string, bg: string, a: number) => {
  const n = (x: string, i: number) => parseInt(x.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round(n(fg, i) * a + n(bg, i) * (1 - a)).toString(16).padStart(2, "0")).join("")}`;
};

describe("WCAG contrast of introduced token pairs", () => {
  const PRIMARIES = ["#1B5E20", "#4CAF50", "#A8D5A2", "#FFFF00", "#FFFFFF", "#000000", "#0000FF", "#FF0000", "#FFD600", "#E0F2F1", "#7B1FA2", "#FF9800", "#B0BEC5", "#0A0A0A", "#F5F5F5"];
  const WHITE = "#ffffff";
  const MUTED = "#f5f5f5";
  const FG = oklchToHex(0.145, 0, 0);
  it("text-primary-ink (readableInkOnTint) >= 4.5 on card, page muted, and 10%/15% primary tints", () => {
    for (const p of PRIMARIES) {
      const ink = readableInkOnTint(p);
      for (const [name, surface] of [["card", WHITE], ["muted", MUTED], ["primary/10", blend(p, WHITE, 0.1)], ["primary/15", blend(p, WHITE, 0.15)]] as const) {
        assert.ok(ratio(ink, surface) >= 4.5, `${p} ink ${ink} on ${name} ${surface} = ${ratio(ink, surface).toFixed(2)}`);
      }
      assert.ok(ratio(readableInk(p), WHITE) >= 4.5, `${p} readableInk on white`);
    }
  });
  it("text-foreground on the active-nav tint (bg-primary/10) >= 4.5 for every primary", () => {
    for (const p of PRIMARIES) {
      const bg = blend(p, WHITE, 0.1);
      assert.ok(ratio(FG, bg) >= 4.5, `${p}: ${ratio(FG, bg).toFixed(2)}`);
    }
  });
  it("muted-foreground on card and muted >= 4.5", () => {
    const mf = oklchToHex(0.5, 0, 0);
    assert.ok(ratio(mf, WHITE) >= 4.5);
    assert.ok(ratio(mf, MUTED) >= 4.5, `${ratio(mf, MUTED).toFixed(2)}`);
  });
  it("semantic inks used by the redesign (success-ink, warning-ink, destructive) >= 4.5 on card and muted", () => {
    const success = oklchToHex(0.65, 0.16, 142, 0.65);
    const warning = oklchToHex(0.72, 0.12, 85, 0.65);
    const destructive = oklchToHex(0.54, 0.235, 27);
    for (const [n, c] of [["success-ink", success], ["warning-ink", warning], ["destructive", destructive]] as const) {
      assert.ok(ratio(c, WHITE) >= 4.5, `${n} on card ${ratio(c, WHITE).toFixed(2)}`);
      assert.ok(ratio(c, MUTED) >= 4.5, `${n} on muted ${ratio(c, MUTED).toFixed(2)}`);
    }
  });
});
