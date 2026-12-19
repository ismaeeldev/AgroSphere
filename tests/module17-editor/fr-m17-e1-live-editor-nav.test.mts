// Module 17 E1: the dedicated "Live Editor" sidebar entry. Pure nav logic for every role combination, availability gating, placement,
// the launch/"New" pill rule, string table, breadcrumb, and static guards (server-side availability, no client fetch, motion rules, Settings button untouched).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Role } from "@prisma/client";
import { getVisibleNavSections } from "../../lib/dashboard-nav.ts";
import { getLockedNavSections } from "../../lib/dashboard-nav-locked.ts";
import { EDITOR_ACCESS_ROLES } from "../../lib/editor/access.ts";
import { LIVE_EDITOR_LAUNCH, NEW_PILL_DAYS, liveEditorNewPillVisible } from "../../lib/editor/launch.ts";
import { NAV_STRINGS, navT } from "../../lib/editor/nav-strings.ts";
import { buildDashboardCrumbs } from "../../components/dashboard/layout/DashboardBreadcrumb.tsx";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const src = (p: string) => readFileSync(ROOT + p, "utf8");
const ROLES: Role[] = ["tenant_owner", "tenant_admin", "order_manager", "finance_manager", "product_manager", "content_manager"];
const EXTRA: Role[] = ["platform_owner", "platform_staff", "field_officer", "customer"];
const has = (roles: Role[], plan: "startup" | "standard" | "business", avail?: boolean) => getVisibleNavSections(roles, plan, { liveEditorAvailable: avail }).some((s) => s.key === "live-editor");

test("single roles: only the editor roles see it, and only when available", () => {
  for (const r of [...ROLES, ...EXTRA]) {
    for (const plan of ["startup", "standard", "business"] as const) {
      assert.equal(has([r], plan, true), EDITOR_ACCESS_ROLES.includes(r), `${r}/${plan} available`);
      assert.equal(has([r], plan, false), false, `${r}/${plan} unavailable`);
      assert.equal(has([r], plan), false, `${r}/${plan} option omitted hides it`);
    }
  }
});

test("every role combination (all 63 non-empty subsets) is the union", () => {
  for (let m = 1; m < 1 << ROLES.length; m++) {
    const roles = ROLES.filter((_, i) => m & (1 << i));
    assert.equal(has(roles, "startup", true), roles.some((r) => EDITOR_ACCESS_ROLES.includes(r)), roles.join("+"));
    assert.equal(has(roles, "startup", false), false);
  }
  assert.equal(has([], "business", true), false);
});

test("placed directly below Storefront CMS; the other sections are unchanged by the flag", () => {
  const on = getVisibleNavSections(["tenant_owner"], "business", { liveEditorAvailable: true });
  const i = on.findIndex((s) => s.key === "storefront-cms");
  assert.equal(on[i + 1].key, "live-editor");
  assert.deepEqual(on[i + 1], { key: "live-editor", label: "Live Editor", href: "/dashboard/editor" });
  const off = getVisibleNavSections(["tenant_owner"], "business");
  assert.deepEqual(on.filter((s) => s.key !== "live-editor"), off);
  assert.deepEqual(getVisibleNavSections(["content_manager"], "startup", { liveEditorAvailable: true }).map((s) => s.key), ["home", "case-studies", "storefront-cms", "live-editor", "support"]);
});

test("a hidden entry never becomes a locked-plan entry", () => {
  assert.ok(!getLockedNavSections(["tenant_owner"], "startup").some((s) => s.key === ("live-editor" as never)));
});

test("EDITOR_ACCESS_ROLES is imported, not copied", () => {
  assert.match(src("lib/dashboard-nav.ts"), /import \{ EDITOR_ACCESS_ROLES \} from "@\/lib\/editor\/access"/);
  assert.doesNotMatch(src("lib/dashboard-nav.ts"), /"content_manager"\s*\]\s*;?\s*\n.*live-editor/);
});

test("New pill: hidden once seen, hidden after 60 days, shown before", () => {
  assert.equal(LIVE_EDITOR_LAUNCH, "2026-12-19");
  assert.equal(NEW_PILL_DAYS, 60);
  assert.equal(liveEditorNewPillVisible(new Date("2026-12-19T10:00:00Z"), false), true);
  assert.equal(liveEditorNewPillVisible(new Date("2026-12-19T10:00:00Z"), true), false);
  assert.equal(liveEditorNewPillVisible(new Date("2027-02-16T23:59:00Z"), false), true);
  assert.equal(liveEditorNewPillVisible(new Date("2027-02-17T00:00:00Z"), false), false);
  assert.equal(liveEditorNewPillVisible(new Date("2026-12-19T10:00:00Z"), false, "not-a-date"), false);
});

test("string table and breadcrumb", () => {
  assert.equal(navT("nav.liveEditor.tooltip"), "Edit your storefront visually");
  for (const v of Object.values(NAV_STRINGS)) assert.ok(!v.includes("!"));
  const sections = getVisibleNavSections(["tenant_owner"], "business", { liveEditorAvailable: true });
  assert.deepEqual(buildDashboardCrumbs("/dashboard/editor", sections).map((c) => c.label), ["Dashboard", "Live Editor"]);
});

test("static guards: server-computed once, no client fetch, motion-safe, Settings button untouched", () => {
  const layout = src("app/(dashboard)/layout.tsx");
  assert.equal((layout.match(/liveEditorAvailableForTenant\(/g) ?? []).length, 1);
  assert.match(layout, /<DashboardSidebar [^>]*liveEditorAvailable=\{liveEditorAvailable\}/);
  const pill = src("components/dashboard/layout/LiveEditorNewPill.tsx");
  assert.doesNotMatch(pill, /fetch\(|XMLHttpRequest/);
  assert.match(pill, /try \{[\s\S]*localStorage/);
  const css = src("components/shell/shell.css");
  const anim = css.slice(css.indexOf("sh-new-shimmer {"), css.indexOf("@media (prefers-reduced-motion", css.indexOf("sh-new-shimmer {")));
  assert.doesNotMatch(anim, /\b(width|height|top|left|margin|padding)\s*:/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{ \.sh-new::after \{ animation: none; \}/);
  assert.match(css, /animation: sh-new-shimmer [^;]* 1 both/);
  const settings = src("components/dashboard/settings/SettingsShell.tsx");
  assert.match(settings, /data-testid="open-live-editor"/);
  assert.match(settings, /\/dashboard\/editor/);
});
