import assert from "node:assert/strict";
import fs from "node:fs";
import { buildDashboardCrumbs } from "../../components/dashboard/layout/DashboardBreadcrumb";

const t = (n: string, f: () => void) => { f(); console.log("ok ", n); };
const src = (p: string) => fs.readFileSync(p, "utf8");

t("Combobox opens on click and focus and renders its list in a portal", () => {
  const s = src("components/dashboard/ui/Combobox.tsx");
  assert.match(s, /onClick=\{\(\) => \{ if \(!disabled && !open\) openList\("selected"\)/);
  assert.match(s, /onFocus=\{[^}]*openList\("selected"\)/);
  assert.match(s, /createPortal\(/);
  assert.doesNotMatch(s, /absolute inset-x-0 top-full/, "list must not be an in-flow absolute child (clips inside overflow-hidden parents)");
  assert.match(s, /const flip = /, "flips above when there is no room below");
});

t("WCAG 2.5.3: aria-labels start with the visible text", () => {
  assert.doesNotMatch(src("components/dashboard/layout/BannerStrip.tsx"), /Show all \$\{ordered\.length\} notices/);
  assert.match(src("components/dashboard/layout/BannerStrip.tsx"), /aria-label=\{`\+\$\{more\} more/);
  const side = src("components/dashboard/layout/DashboardSidebar.tsx");
  assert.match(side, /aria-label=\{`\$\{brandName\} \$\{planLabel\(plan\)\} Workspace menu`\}/);
  assert.match(side, /data-initials=/, "initials are CSS content, not visible DOM text");
  assert.match(src("components/shell/shell.css"), /\.sh-tile\[data-initials\]::before/);
  assert.match(src("components/shared/UserMenu.tsx"), /getInitials\(userName\)\} account menu for/);
});

t("small headings keep normal tracking; display sizes keep the tight tracking", () => {
  const css = src("app/globals.css");
  assert.match(css, /h1, h2, h3, h4, \.font-heading \{[^}]*letter-spacing: -0\.03em/);
  assert.match(css, /:is\(h1, h2, h3, h4, \.font-heading\):is\(\.text-xs, \.text-sm, \.text-base\) \{\s*letter-spacing: normal/);
});

t("forced-colors: Switch on/off, focus ring and badge borders use system colours", () => {
  const css = src("app/globals.css");
  const i = css.indexOf("Forced colours (Windows high contrast), shared primitives");
  assert.ok(i > 0);
  const b = css.slice(i);
  assert.match(b, /:focus-visible \{ outline: 2px solid Highlight/);
  assert.match(b, /\[data-slot="switch"\]\[data-checked\] \{ background: Highlight/);
  assert.match(b, /\[data-slot="switch"\] \{ border: 2px solid CanvasText/);
  assert.match(b, /\[data-slot="badge"\]/);
});

t("staff password reset screens honour the dash-theme cookie; storefront variants stay light", () => {
  assert.match(src("app/(storefront)/forgot-password/page.tsx"), /staffTheme=\{fromDashboard\}/);
  const reset = src("app/(storefront)/reset-password/page.tsx");
  assert.match(reset, /cookies\(\)\)\.has\(DASH_THEME_COOKIE\)/);
  assert.match(reset, /staffTheme=\{staffTheme\}/);
});

t("breadcrumbs: edit/new/order labels and settings page titles", () => {
  const id = "cmabcdefghijklmnopqrstuv";
  const label = (p: string) => buildDashboardCrumbs(p, []).map((c) => c.label);
  assert.deepEqual(label(`/dashboard/products/${id}/edit`), ["Dashboard", "Products", "Edit product"]);
  assert.deepEqual(label(`/dashboard/orders/${id}`), ["Dashboard", "Orders", "Order QRSTUV"]);
  assert.equal(label("/dashboard/products/new").at(-1), "New product");
  assert.equal(label("/dashboard/staff/invite").at(-1), "Invite staff");
  assert.equal(label(`/dashboard/case-studies/${id}/edit`).at(-1), "Edit case study");
  assert.equal(label("/dashboard/settings/branding").at(-1), "Brand and theme");
  assert.equal(label("/dashboard/settings/pages").at(-1), "Page visibility");
  for (const l of label(`/dashboard/orders/${id}`)) assert.ok(!l.includes("detail"));
});

t("shell, ui and shared (non table) components use logical properties", () => {
  const files = ["components/shell/sidebar-frame.tsx", "components/dashboard/layout/DashboardTopbar.tsx", "components/dashboard/layout/BannerStrip.tsx", "components/dashboard/ui/Combobox.tsx", "components/ui/dialog.tsx", "components/ui/dropdown-menu.tsx", "components/ui/select.tsx", "components/ui/table.tsx", "components/shared/PageHeader.tsx", "components/shared/Banner.tsx"];
  const physical = /(?<![\w-])-?(?:ml|mr|pl|pr)-[\d\[]|(?<![\w-])text-(?:left|right)(?![\w-])|(?<![\w-])(?:left|right)-(?!1\/2)[\d\[]/;
  for (const f of files) assert.doesNotMatch(src(f), physical, f);
  const css = src("components/shell/shell.css");
  assert.doesNotMatch(css, /text-align:\s*left|margin-right|padding-left|border-left(?!:)|border-right/);
  assert.match(src("components/ui/switch.tsx"), /rtl:data-checked:-translate-x-\[18px\]/);
});

t("gallery shows DataTable, FilterBar, DateRangePicker and SavedViews in every state", () => {
  const g = src("components/dashboard/ui/GalleryTables.tsx");
  for (const k of ["FilterBar", "DateRangePicker", "SavedViews", "isLoading", "isFiltered", "error={{", "bulkActions", "exportAll", "enableRowSelection", "rowActions"]) assert.ok(g.includes(k), k);
  assert.ok(src("components/dashboard/ui/UiGallery.tsx").includes("<GalleryTables />"));
});
