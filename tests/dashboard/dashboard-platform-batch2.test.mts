// Platform batch 2 (staff, billing, audit, staff auth screens): source-level regression guards.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DASH_THEME_SCRIPT } from "../../lib/dashboard/theme-pref";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const t = (n: string, f: () => void) => { f(); console.log("ok ", n); };

t("staff auth screens opt into the dashboard colour scheme; storefront shells do not", () => {
  for (const f of ["app/(dashboard)/dashboard/login/layout.tsx", "app/(dashboard)/dashboard/403/page.tsx", "app/(dashboard)/dashboard/accept-invite/layout.tsx"]) {
    assert.match(read(f), /<DashboardAuthShell[^>]*staffTheme/, f);
  }
  for (const f of ["app/(storefront)/login/layout.tsx", "app/(storefront)/signup/layout.tsx"]) {
    assert.doesNotMatch(read(f), /staffTheme/, f);
  }
  // forgot-password serves staff and customers: dark only for ?from=dashboard (never unconditional)
  assert.match(read("app/(storefront)/forgot-password/page.tsx"), /staffTheme={fromDashboard}/);
  const shell = read("components/auth/DashboardAuthShell.tsx");
  assert.match(shell, /staffTheme && <script nonce=\{nonce\}/); // CSP nonce on the pre-paint script
  assert.match(shell, /staffTheme && <AuthThemeMarker/);
  assert.ok(DASH_THEME_SCRIPT.includes("dash-theme"));
});

t("AuthThemeMarker applies and then clears the dark class", () => {
  const m = read("components/auth/AuthThemeMarker.tsx");
  assert.match(m, /applyDashTheme\(/);
  assert.match(m, /classList\.remove\("dark"\)/);
});

t("dark auth CSS deepens white-on-primary surfaces without hard-coded colours", () => {
  const css = read("components/auth/auth.css");
  const block = css.slice(css.indexOf(".dark .auth-dash {"));
  assert.match(block, /--au-btn-bg: color-mix/);
  assert.match(block, /\.auth-split__panel/);
  assert.doesNotMatch(block, /#[0-9a-fA-F]{3,8}\b|rgb\(/);
  assert.doesNotMatch(block, /--primary: color-mix\(in oklab, var\(--primary\)/); // a self-referential custom property is invalid
});

t("staff login keeps the forgot-password path to the staff-aware reset flow", () => {
  assert.match(read("app/(dashboard)/dashboard/login/page.tsx"), /href="\/forgot-password\?from=dashboard"/);
  assert.match(read("app/(storefront)/forgot-password/page.tsx"), /from === "dashboard"/);
});

t("audit filter controls share one 44px height (no md:min-h-9 mix)", () => {
  const v = read("components/dashboard/audit/AuditLogView.tsx");
  assert.doesNotMatch(v, /md:min-h-9/);
  assert.match(v, /md:min-h-11 md:w-52/);
});

t("billing section headings use the body font at normal tracking (heading font squeezes word gaps at 16px)", () => {
  const b = read("app/(dashboard)/dashboard/billing/page.tsx");
  assert.equal((b.match(/font-sans text-base font-semibold tracking-normal/g) ?? []).length, 2);
});

t("/staff/[id] and /staff/invite stay thin aliases onto the staff list", () => {
  assert.match(read("app/(dashboard)/dashboard/staff/[id]/page.tsx"), /redirect\("\/dashboard\/staff"\)/);
  assert.match(read("app/(dashboard)/dashboard/staff/invite/page.tsx"), /redirect\("\/dashboard\/staff\?invite=1"\)/);
});
