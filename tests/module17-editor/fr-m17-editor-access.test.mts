// Module 17.2: the route guard DECISION (unauthenticated, wrong role, flag off, tenant switch off, env kill switch) and static proof that the editor
// is a separate route group with its own guard, not an x-pathname exemption; plus the single-entry-button diff test.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EDITOR_ACCESS_ROLES, decideEditorAccess, liveEditorKillSwitchOn, type EditorAccessInput } from "../../lib/editor/access.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const ok: EditorAccessInput = { hasSession: true, tenantMatches: true, roles: ["tenant_owner"], env: {}, tenantDisabled: false, flagEnabled: true };
const d = (o: Partial<EditorAccessInput>) => decideEditorAccess({ ...ok, ...o });

test("allowed roles: owner, admin, content_manager", () => {
  for (const r of ["tenant_owner", "tenant_admin", "content_manager"]) assert.equal(d({ roles: [r] }), "ok", r);
  assert.deepEqual([...EDITOR_ACCESS_ROLES].sort(), ["content_manager", "tenant_admin", "tenant_owner"]);
});

test("EDITOR_ACCESS_ROLES equals EDITOR_ROLES in lib/cms/editor-token.ts", () => {
  const m = read("lib/cms/editor-token.ts").match(/EDITOR_ROLES: Role\[\] = \[([^\]]+)\]/)!;
  const roles = [...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]).sort();
  assert.deepEqual(roles, [...EDITOR_ACCESS_ROLES].sort());
});

test("refused roles: order / product / finance manager, customer, empty", () => {
  for (const r of ["order_manager", "product_manager", "finance_manager", "customer", "super_admin"]) assert.equal(d({ roles: [r] }), "forbidden", r);
  assert.equal(d({ roles: [] }), "forbidden");
});

test("unauthenticated and wrong-tenant sessions are sent to sign in, never to the editor", () => {
  assert.equal(d({ hasSession: false }), "unauthenticated");
  assert.equal(d({ tenantMatches: false }), "unauthenticated");
  assert.equal(d({ hasSession: false, roles: [] }), "unauthenticated");
});

test("kill switches answer not_found only AFTER the role check (a disabled editor does not reveal itself to a non-editor)", () => {
  assert.equal(d({ env: { LIVE_EDITOR_DISABLED: "1" } }), "not_found");
  assert.equal(d({ env: { LIVE_EDITOR_DISABLED: "0" } }), "ok");
  assert.equal(d({ tenantDisabled: true }), "not_found");
  assert.equal(d({ flagEnabled: false }), "not_found");
  assert.equal(d({ flagEnabled: null }), "ok", "no FeatureFlag row = on");
  assert.equal(d({ flagEnabled: undefined, tenantDisabled: null }), "ok");
  assert.equal(d({ roles: ["order_manager"], env: { LIVE_EDITOR_DISABLED: "1" } }), "forbidden");
  assert.equal(d({ hasSession: false, flagEnabled: false }), "unauthenticated");
  assert.equal(liveEditorKillSwitchOn({ LIVE_EDITOR_DISABLED: "1" }), true);
  assert.equal(liveEditorKillSwitchOn({}), false);
});

test("separate (editor) route group with its own layout that runs the guard; no x-pathname exemption", () => {
  const layout = read("app/(editor)/dashboard/editor/layout.tsx");
  const page = read("app/(editor)/dashboard/editor/page.tsx");
  assert.match(layout, /requireEditorAccess\(\)/);
  assert.match(page, /requireEditorAccess\(\)/);
  assert.ok(!/DashboardSidebar|DashboardTopbar/.test(layout), "editor layout must not render dashboard chrome");
  const guard = read("lib/editor/access-server.ts");
  assert.match(guard, /guardDashboardRoute\(\[\.\.\.EDITOR_ROLES\]/);
  assert.match(guard, /LIVE_EDITOR|liveEditorKillSwitchOn/);
  assert.match(guard, /"live_editor"/);
  assert.match(guard, /liveEditorDisabled/);
  for (const f of ["app/(editor)/dashboard/editor/layout.tsx", "app/(editor)/dashboard/editor/page.tsx", "lib/editor/access-server.ts"]) {
    const txt = read(f);
    assert.ok(!/startsWith\(["']\/dashboard\/editor/.test(txt), `${f}: exemption by pathname`);
  }
  for (const f of ["app/(dashboard)/layout.tsx", "app/(dashboard)/dashboard/layout.tsx"]) assert.ok(!/dashboard\/editor/.test(read(f)), `${f} must not mention the editor (no exemption)`);
  const dash = read("app/(dashboard)/layout.tsx");
  assert.match(dash, /<DashboardSidebar/);
  assert.match(dash, /<DashboardTopbar/);
  const proxy = read("proxy.ts");
  assert.ok(!/dashboard\/editor/.test(proxy) || /frame/i.test(proxy), "proxy must not exempt the editor path from auth");
});

test("the gallery route is dev-only", () => {
  assert.match(read("app/(editor)/dashboard/editor/state-gallery/page.tsx"), /process\.env\.NODE_ENV === "production"\) notFound\(\)/);
});

test("exactly ONE entry button in the Settings shell, gated by the page; sidebar config has no editor item", () => {
  const shell = read("components/dashboard/settings/SettingsShell.tsx");
  assert.equal((shell.match(/href="\/dashboard\/editor"/g) ?? []).length, 1);
  assert.equal((shell.match(/>\s*Open Live Editor\s*</g) ?? []).length, 1);
  assert.match(shell, /View live store/);
  assert.match(read("app/(dashboard)/dashboard/settings/content/page.tsx"), /liveEditor=\{await liveEditorAvailableForTenant\(tenantId\)\}/);
  for (const f of ["components/dashboard/layout/DashboardSidebar.tsx", "components/dashboard/layout/DashboardTopbar.tsx"]) assert.ok(!/dashboard\/editor|Live Editor/.test(read(f)), f);
  for (const p of ["branding", "pages", "seo", "support", "appearance"]) {
    let txt = "";
    try { txt = read(`app/(dashboard)/dashboard/settings/${p}/page.tsx`); } catch { continue; }
    assert.ok(!/liveEditor/.test(txt), `${p} page must not show the button`);
  }
});

test("diff test: SettingsShell with the button block removed equals the stored snapshot (nothing else changed)", () => {
  const shell = read("components/dashboard/settings/SettingsShell.tsx");
  const stripped = shell.replace(/\s*\{\/\* LIVE-EDITOR-ENTRY:start \*\/\}[\s\S]*?\{\/\* LIVE-EDITOR-ENTRY:end \*\/\}/, "").replace(/\r\n/g, "\n");
  const snap = read("tests/fixtures/m17-settings-shell.snapshot.txt").replace(/\r\n/g, "\n");
  assert.equal(createHash("sha256").update(stripped).digest("hex"), createHash("sha256").update(snap).digest("hex"));
});
