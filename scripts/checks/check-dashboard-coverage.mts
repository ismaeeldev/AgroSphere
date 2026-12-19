// Dashboard coverage guard. Run: npx tsx scripts/checks/check-dashboard-coverage.mts
//   --json            print the full per-file inventory (used to build docs/DASHBOARD-COVERAGE-AUDIT.md)
//   --write-manifest  regenerate docs/dashboard-coverage-manifest.json (human review required: it is the "reviewed" list)
// Enumerates app/(dashboard)/** and components/dashboard/** (tier "dashboard") plus every shared file they import
// transitively under components/, context/, hooks/ (tier "shared"). FAILS on:
//  - a page without a sibling loading.tsx (unless allowlisted alias/redirect)
//  - a dashboard-tier file missing from (or stale/misclassified in) docs/dashboard-coverage-manifest.json
//  - a shared dependency that is not in the manifest
//  - raw <table>, window.confirm/alert/prompt, hard-coded colour classes / hex, onClick on non-interactive
//    elements without role + keyboard handler, outline-none without a focus replacement, a mutation (fetch
//    POST/PUT/PATCH/DELETE) in a file with no toast / inline error feedback.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const TREE_ROOTS = ["app/(dashboard)", "components/dashboard"];
const SHARED_DIRS = ["components", "context", "hooks"];
const EXTS = [".tsx", ".ts"];

/** key = "rule|relpath" -> reason. Keep tiny; every entry is a reviewed exception. */
export const ALLOWLIST: Record<string, string> = {
  "skeleton-parity|app/(dashboard)/dashboard/products/import/loading.tsx": "the preview table only appears at wizard step 2; the first paint is the step bar and upload dropzone the skeleton mirrors",
  "skeleton-parity|app/(dashboard)/dashboard/analytics/loading.tsx": "trend/funnel charts live in non-default report tabs; the default Cohort tab is a table (each report has its own Suspense ReportSkeleton)",
  "skeleton-parity|app/(dashboard)/dashboard/ai/diagnosis/loading.tsx": "the page has no chart; the shared KpiCard imports the optional Sparkline, which the heuristic reads as a chart",
  "raw-table|components/dashboard/charts/ChartFrame.tsx": "the chart's accessible table view: a small static table of the plotted values, not a data list (no sort/filter/paging)",
  "raw-table|components/dashboard/analytics/Reports.tsx": "month-by-product revenue matrix with row/column headers inside a focusable scroll region (the shared Table nested a second scroll region and failed axe scrollable-region-focusable at 390)",
  "raw-table|components/dashboard/charts/Heatmap.tsx": "a heatmap matrix with row/column headers; DataTable cannot express a coloured cohort grid",
  "skeleton-parity|app/(dashboard)/dashboard/billing/stripe/return/loading.tsx": "the page's only heading is the h1 inside its status card, which the skeleton card stands in for",
  "no-loading|app/(dashboard)/dashboard/[...slug]/page.tsx": "catch-all renders notFound() immediately; nothing to stream",
  "click-non-interactive|components/dashboard/case-studies/ProductCombobox.tsx": "ARIA listbox option; keyboard handled by the combobox input via aria-activedescendant",
  "click-non-interactive|components/dashboard/ui/Combobox.tsx": "ARIA listbox option; keyboard handled by the combobox input via aria-activedescendant",
  "click-non-interactive|components/dashboard/dosage/DosageConfigDialog.tsx": "ARIA listbox option; keyboard handled by the combobox input via aria-activedescendant",
  "outline-none|components/dashboard/case-studies/CaseStudyEditorClient.tsx": "tag input sits in a container with focus-within ring (also allowlisted in check-a11y)",
  "hardcoded-colour|components/dashboard/customers/SupportSettingsClient.tsx": "faithful preview of the storefront footer on the dark primary-glass surface (white text is the storefront's own design)",
  "hardcoded-colour|components/dashboard/settings/ColorField.tsx": "#000000 is the required fallback value of a native <input type=color>",
};

export type Violation = { rule: string; file: string; line: number; msg: string };
export type Entry = { path: string; tier: "dashboard" | "shared"; kind: string; runtime: "server" | "client" | "n/a" };

const norm = (p: string) => p.replace(/\\/g, "/");

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx?|mts)$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

function resolveImport(from: string, spec: string, root: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(root, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
  else return null;
  const cands = [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => path.join(base, "index" + e))];
  for (const c of cands) if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  return null;
}

function importsOf(file: string, root: string): string[] {
  const src = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const specs: string[] = [];
  const visit = (n: ts.Node) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) specs.push(n.moduleSpecifier.text);
    else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) specs.push(n.arguments[0].text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return specs.map((s) => resolveImport(file, s, root)).filter((x): x is string => !!x);
}

export function enumerate(root = ROOT): { dashboard: string[]; shared: string[] } {
  const tree = TREE_ROOTS.flatMap((r) => walk(path.join(root, r))).map(norm);
  const treeSet = new Set(tree);
  const seen = new Set<string>(tree);
  const queue = [...tree];
  const shared: string[] = [];
  while (queue.length) {
    const f = queue.pop()!;
    for (const imp of importsOf(f, root)) {
      const n = norm(imp);
      if (seen.has(n)) continue;
      const rel = norm(path.relative(root, n));
      if (!SHARED_DIRS.some((d) => rel.startsWith(d + "/"))) continue;
      seen.add(n);
      shared.push(n);
      queue.push(n);
    }
  }
  const rel = (a: string[]) => a.map((p) => norm(path.relative(root, p))).sort();
  return { dashboard: rel([...treeSet]), shared: rel(shared) };
}

export function classify(rel: string, src: string): Pick<Entry, "kind" | "runtime"> {
  const base = path.posix.basename(rel);
  const isClient = /^\s*(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(src);
  const runtime: Entry["runtime"] = /\.tsx$/.test(rel) || /^hooks\//.test(rel) ? (isClient ? "client" : "server") : "n/a";
  let kind = "module";
  if (/^app\//.test(rel)) {
    const m = base.replace(/\.tsx?$/, "");
    kind = ["page", "layout", "loading", "error", "not-found", "template"].includes(m) ? m : "route-support";
  } else if (/^components\/ui\//.test(rel)) kind = "ui-primitive";
  else if (/^hooks\//.test(rel)) kind = "hook";
  else if (/^context\//.test(rel)) kind = "context";
  else if (/\.tsx$/.test(rel)) kind = /^components\/dashboard\//.test(rel) ? "dashboard-component" : "shared-component";
  return { kind, runtime };
}

const PALETTE = "red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone";
const COLOUR_RE = new RegExp(`(?:^|[\\s"'\`:])(?:!?)(?:bg|text|border|ring|fill|stroke|from|to|via|divide|outline|shadow|accent|decoration|caret|placeholder)-(?:${PALETTE})-\\d{2,3}\\b`);
const BWT_RE = /(?:^|[\s"'`:])(?:bg|text|border|ring|fill|stroke|divide|outline)-(?:white|black)(?:\/\d+)?(?=$|[\s"'`])/;
const HEX_RE = /(?:^|[\s"'`:(,])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?=$|[\s"'`;,)])/;
const NONINTERACTIVE = new Set(["div", "span", "li", "p", "section", "article", "td", "tr", "th", "img", "svg", "ul", "header", "footer", "main", "nav", "aside", "h1", "h2", "h3", "h4", "label"]);

export type Metrics = Record<string, number | string[]>;

/** Scan one file. Returns violations (guard rules) and descriptive metrics (inventory). */
export function scanSource(src: string, file: string): { violations: Violation[]; metrics: Metrics } {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, /\.tsx$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const v: Violation[] = [];
  const m: Record<string, number> = {};
  const bump = (k: string) => (m[k] = (m[k] ?? 0) + 1);
  const add = (n: ts.Node, rule: string, msg: string) => v.push({ rule, file, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, msg });
  const isStrLit = (n: ts.Node): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateHead | ts.TemplateMiddle | ts.TemplateTail =>
    ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n);

  const visit = (n: ts.Node) => {
    if (isStrLit(n)) {
      const t = n.text;
      if (COLOUR_RE.test(t) || BWT_RE.test(t)) add(n, "hardcoded-colour", `hard-coded colour class in "${t.slice(0, 60)}"`);
      else if (HEX_RE.test(t) && !/^(\/|https?:)/.test(t)) add(n, "hardcoded-colour", `hex colour in "${t.slice(0, 40)}"`);
      if (/(^|\s)(?:focus:|focus-visible:)?outline-none(\s|$)/.test(t)) {
        let el: ts.Node | undefined = n;
        while (el && !ts.isJsxOpeningElement(el) && !ts.isJsxSelfClosingElement(el)) el = el.parent;
        const ctx = el ? el.getText() : t;
        const ok = /focus(?:-visible|-within)?:(?:ring|outline|border|shadow|bg-|underline)|(?:^|[\s"'`])ring-|FOCUS_RING|focusRing|tabIndex=\{-1\}|focus-ring/.test(ctx);
        if (!ok) add(n, "outline-none", `outline-none without focus-visible replacement in "${t.slice(0, 60)}"`);
      }
    }
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText();
      if (tag === "table") add(n, "raw-table", "raw <table>: use DataTable");
      if (["button", "input", "select", "textarea", "dialog"].includes(tag)) bump("raw_" + tag);
      const names = new Set(n.attributes.properties.filter(ts.isJsxAttribute).map((a) => a.name.getText()));
      if (names.has("style")) bump("inline_style");
      if (names.has("aria-label") || names.has("aria-labelledby")) bump("aria_label");
      if (tag === "Button" && names.has("loading")) bump("button_loading");
      if (NONINTERACTIVE.has(tag) && names.has("onClick")) {
        const oc = n.attributes.properties.filter(ts.isJsxAttribute).find((a) => a.name.getText() === "onClick");
        const handler = oc?.initializer?.getText() ?? "";
        const stopOnly = /stopPropagation\(\)/.test(handler) && !/[;{]\s*(?!e\.stopPropagation)[a-z]/i.test(handler.replace(/\{?\s*\(?e\)?\s*=>\s*\{?\s*e\.stopPropagation\(\);?\s*\}?\s*\}?/, ""));
        const hasRole = names.has("role") && names.has("tabIndex") && (names.has("onKeyDown") || names.has("onKeyUp") || names.has("onKeyPress"));
        if (!hasRole && !stopOnly) add(n, "click-non-interactive", `onClick on <${tag}> without role + tabIndex + key handler`);
      }
    }
    if (ts.isCallExpression(n)) {
      const t = n.expression.getText();
      if (/^(window\.|globalThis\.)(confirm|alert|prompt)$/.test(t) || (/^(confirm|alert|prompt)$/.test(t) && !new RegExp(`(function|const|let)\\s+${t}\\b|[(,{]\\s*${t}\\s*[,)}:=]`).test(src))) add(n, "native-dialog", `${t}() is banned: use ConfirmDialog + toast`);
      if (/^console\.(log|warn|error|debug|info)$/.test(t)) bump("console");
      if (t === "fetch" || /^(api|apiFetch|request)\w*$/.test(t)) {
        const a = n.arguments[1]?.getText() ?? "";
        if (/method:\s*["'`](POST|PUT|PATCH|DELETE)["'`]/i.test(a)) bump("mutations");
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);

  if (/\bTODO\b|\bFIXME\b|\bXXX\b/.test(src)) bump("todo");
  if (/animate-spin/.test(src)) bump("spinner");
  if (/<Skeleton|animate-pulse/.test(src)) bump("skeleton");
  if (/motion-reduce:|motion-safe:/.test(src)) bump("motion_guard");
  if (/\b(useToast|toast\.)/.test(src) || /\btoast(?:Success|Error)\b/.test(src)) bump("toast");
  const ds = ["PageHeader", "DataTable", "FormSectionCard", "StickySaveBar", "FormFooter", "FieldError", "UrlPagination", "SearchField", "UrlSearchField", "FilterChips", "EmptyState", "ConfirmDialog", "AlertDialog", "Dialog", "Sheet", "Popover", "DropdownMenu", "Tooltip", "Tabs", "Badge", "Card", "Skeleton", "Progress", "Switch", "Checkbox", "Slider", "Select", "Textarea", "Input", "Accordion", "Avatar", "Breadcrumb", "Alert", "Command", "Calendar", "UnsavedChangesGuard", "CopyButton", "useFormErrors", "useOptimisticAction"];
  const used: string[] = [];
  for (const d of ds) if (new RegExp(`<${d}\\b|\\b${d}\\(`).test(src) || (d.startsWith("use") && new RegExp(`\\b${d}\\b`).test(src))) used.push(d);
  if (/<Button\b/.test(src)) used.push("Button");
  if (/\btoast\b/.test(src) && m.toast) used.push("toast");

  // mutation feedback
  if ((m.mutations ?? 0) > 0) {
    const feedback = /\btoast\b|useToast|FieldError|role=["']alert["']|\bsetError\(|\bonError\b|useFormErrors|\bcatch\s*\(|\.catch\(/.test(src);
    if (!feedback) v.push({ rule: "mutation-no-feedback", file, line: 1, msg: "file performs a mutation but has no toast / inline error feedback" });
  }
  return { violations: v, metrics: { ...m, uses: used } };
}

export type Manifest = { generatedBy: string; note: string; files: Entry[] };

export function loadManifest(root = ROOT): Manifest | null {
  const p = path.join(root, "..", "docs", "dashboard-coverage-manifest.json");
  return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf8")) as Manifest) : null;
}

// ---------------------------------------------------------------------------------------------------------
// Skeleton rules: every page has its OWN loading.tsx mirroring its real layout.
// ---------------------------------------------------------------------------------------------------------
/** A pure redirect / notFound alias page: short, calls redirect/notFound, renders no JSX. */
export function isAliasPage(src: string): boolean {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  return /\b(permanentRedirect|redirect|notFound)\(/.test(code) && code.split("\n").length < 40 && !/<[A-Za-z][\w.]*[\s/>]/.test(code.replace(/\bPromise<[^>]*>/g, "").replace(/<[A-Za-z.]*>\s*\(/g, ""));
}
export type Sig = { header: boolean; tables: number[]; stats: number[]; charts: number; sectionCards: number; saveBar: boolean };
const GENERIC_SKELETON_FILES = new Set(["components/dashboard/skeletons.tsx", "components/shared/LoadingSkeleton.tsx"]);
/** Pages that stream several async panels: each must own a Suspense boundary somewhere in its tree. */
export const MULTI_PANEL_PAGES = ["app/(dashboard)/dashboard/page.tsx", "app/(dashboard)/dashboard/analytics/page.tsx", "app/(dashboard)/dashboard/finance/page.tsx"];

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
/** Comment- and component-name-insensitive body, used to prove two loading.tsx files are not copies. */
export function normaliseLoading(src: string) {
  return stripComments(src).replace(/export default function \w+/, "export default function X").replace(/\s+/g, " ").trim();
}
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
const nums = (s: string, re: RegExp) => [...s.matchAll(re)].map((m) => Number(m[1]));

/** Structural signature of a loading.tsx (plus the page-specific *Skeleton components it imports). */
export function loadingSignature(src: string, extra = ""): Sig {
  const t = stripComments(src) + "\n" + stripComments(extra);
  return {
    header: /PageHeaderSkeleton|SettingsLoadingFrame|data-skeleton="header"/.test(t),
    tables: nums(t, /<TableSkeleton[^>]*\bcols=\{(\d+)\}/g),
    stats: nums(t, /<StatGridSkeleton[^>]*\bcount=\{(\d+)\}/g),
    charts: count(t, /<ChartSkeleton\b/g),
    sectionCards: count(t, /<SkeletonSectionCard\b|<FormSkeleton\b|<OperationalCardSkeleton\b|data-skeleton="section-card"/g),
    saveBar: /<SkeletonSaveBar\b/.test(t),
  };
}
/** What the populated page renders (page file + the dashboard components it reaches, depth 3). */
export function pageSignature(treeSrc: string) {
  return {
    header: /<PageHeader\b|<SettingsShell\b|<HomeHero|<h1\b/.test(treeSrc),
    table: /<DataTable\b|<Table\b/.test(treeSrc),
    chart: /recharts|<\w*Chart\b|Sparkline/.test(treeSrc),
    form: /<FormSectionCard\b|<FormFooter\b|<StickySaveBar\b/.test(treeSrc),
    saveBar: /<FormFooter\b|<StickySaveBar\b/.test(treeSrc),
  };
}

export function pageTree(rel: string, root: string, depth = 3): string[] {
  const seen = new Set<string>([rel]);
  let frontier = [rel];
  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const f of frontier)
      for (const imp of importsOf(path.join(root, f), root)) {
        const r = norm(path.relative(root, imp));
        if (seen.has(r) || !/^components\/dashboard\//.test(r) || /skeleton/i.test(r)) continue;
        seen.add(r);
        next.push(r);
      }
    frontier = next;
  }
  return [...seen];
}

export type ParityPins = Record<string, Sig>;
export function loadPins(root = ROOT): ParityPins | null {
  const p = path.join(root, "..", "docs", "dashboard-skeleton-parity.json");
  return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, "utf8")).routes as ParityPins) : null;
}

export function checkSkeletons(root: string, dashboard: string[], pinsOverride?: ParityPins | null) {
  const v: Violation[] = [];
  const sigs: ParityPins = {};
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
  const loadings = dashboard.filter((f) => /\/loading\.tsx$/.test(f));
  const bodies = new Map<string, string[]>();
  for (const lf of loadings) {
    const src = read(lf);
    const dir = path.posix.dirname(lf);
    const pageSrc = fs.existsSync(path.join(root, dir, "page.tsx")) ? read(path.posix.join(dir, "page.tsx")) : "";
    const alias = !!pageSrc && isAliasPage(pageSrc);
    // imported page-specific skeleton components (merged for the signature)
    const extra = importsOf(path.join(root, lf), root).map((i) => norm(path.relative(root, i))).filter((r) => /^components\/dashboard\//.test(r) && !GENERIC_SKELETON_FILES.has(r)).map(read).join("\n");
    const merged = src + "\n" + extra;
    // a11y: busy status + sr-only/label text; no spinners
    const busy = (/aria-busy/.test(merged) && (/sr-only/.test(merged) || /aria-label=/.test(merged))) || /<(SkeletonFrame|SettingsLoadingFrame)\b/.test(merged);
    if (!busy) v.push({ rule: "skeleton-a11y", file: lf, line: 1, msg: "loading.tsx needs a role=status aria-busy region with sr-only Loading text (use SkeletonFrame)" });
    if (/animate-spin/.test(merged)) v.push({ rule: "skeleton-spinner", file: lf, line: 1, msg: "loading.tsx uses a spinner: use a skeleton mirroring the page" });
    if (alias) continue;
    const n = normaliseLoading(src);
    bodies.set(n, [...(bodies.get(n) ?? []), lf]);
    const route = dir.replace(/^app\/\(dashboard\)\//, "");
    const sig = loadingSignature(src, extra);
    sigs[route] = sig;
    if (!pageSrc) continue;
    // parity against the populated page
    const treeSrc = pageTree(path.posix.join(dir, "page.tsx"), root).filter((f) => f !== "components/dashboard/forms/FormCards.tsx").map(read).join("\n");
    const ps = pageSignature(treeSrc);
    let layoutHeader = false;
    for (let d = dir; d.startsWith("app/(dashboard)/"); d = path.posix.dirname(d)) {
      const lay = path.join(root, d, "layout.tsx");
      if (d !== dir && fs.existsSync(lay) && /<h1\b|<PageHeader\b/.test(fs.readFileSync(lay, "utf8"))) layoutHeader = true;
      if (d === dir && fs.existsSync(lay) && /<h1\b|<PageHeader\b/.test(fs.readFileSync(lay, "utf8"))) layoutHeader = true;
    }
    const hasTable = sig.tables.length > 0;
    const fail = (msg: string) => v.push({ rule: "skeleton-parity", file: lf, line: 1, msg });
    const standalone = /^dashboard\/(login|accept-invite|403)$/.test(route);
    if (layoutHeader && sig.header) fail("header: the route layout already renders the heading, so the skeleton must not repeat it");
    else if (!layoutHeader && !standalone && ps.header && !sig.header) fail("header: page renders a header, skeleton has none");
    if (!layoutHeader && !standalone && !ps.header && sig.header) fail("header: skeleton has a header the page does not render");
    if (ps.table !== hasTable && !(ps.table && /ListSkeleton|DetailSkeleton/.test(merged))) fail(`table: page ${ps.table ? "has a table" : "has no table"}, skeleton ${hasTable ? "has a table skeleton" : "has none"}`);
    // real DataTable column count (one DataTable per file) must equal the skeleton's TableSkeleton cols
    for (const tf of pageTree(path.posix.join(dir, "page.tsx"), root)) {
      const body = stripComments(read(tf));
      if (count(body, /<DataTable\b/g) === 1 && /columns/.test(body)) {
        const real = count(body, /^\s*(?:\{\s*)?(?:accessorKey: "[^"]+",\s*)?(?:id: "[^"]+",\s*)?header:/gm);
        if (real > 0 && sig.tables.length > 0 && !sig.tables.includes(real)) fail(`columns: ${tf} defines ${real} DataTable columns, skeleton TableSkeleton cols=${sig.tables.join(",")}`);
      }
    }
    if (ps.chart && sig.charts === 0 && !/Chart|Spark/i.test(merged)) fail("chart: page renders a chart, skeleton has no chart block");
    if (ps.form && sig.sectionCards === 0 && !/CardSkeleton|Section/.test(merged)) fail("form: page renders form section cards, skeleton has no card blocks");
    if (ps.saveBar && !sig.saveBar && !/FormSkeleton|ProductFormSkeleton|BundleEditorSkeleton/.test(merged)) fail("form: page has a sticky save bar, skeleton has none");
  }
  for (const [, files] of bodies) if (files.length > 1) for (const f of files) v.push({ rule: "skeleton-duplicate", file: f, line: 1, msg: `loading.tsx is structurally identical to ${files.filter((x) => x !== f).join(", ")} (each page needs its own skeleton)` });
  // pins: any change to a skeleton signature needs review
  const pins = pinsOverride !== undefined ? pinsOverride : loadPins(root);
  if (!pins) v.push({ rule: "parity-pins-missing", file: "docs/dashboard-skeleton-parity.json", line: 1, msg: "run with --write-parity after review" });
  else {
    for (const [route, sig] of Object.entries(sigs)) {
      const pin = pins[route];
      if (!pin) v.push({ rule: "parity-pin-drift", file: `app/(dashboard)/${route}/loading.tsx`, line: 1, msg: "skeleton not in docs/dashboard-skeleton-parity.json" });
      else if (JSON.stringify(pin) !== JSON.stringify(sig)) v.push({ rule: "parity-pin-drift", file: `app/(dashboard)/${route}/loading.tsx`, line: 1, msg: `skeleton signature changed (pinned ${JSON.stringify(pin)} vs ${JSON.stringify(sig)}); review against the page then --write-parity` });
    }
    for (const route of Object.keys(pins)) if (!sigs[route]) v.push({ rule: "parity-pin-drift", file: `app/(dashboard)/${route}/loading.tsx`, line: 1, msg: "pinned skeleton no longer exists" });
  }
  // Suspense streaming on multi-panel pages
  for (const pg of MULTI_PANEL_PAGES) {
    if (!fs.existsSync(path.join(root, pg))) continue;
    const treeSrc = pageTree(pg, root).map(read).join("\n");
    if (!/<Suspense\b/.test(treeSrc)) v.push({ rule: "no-suspense", file: pg, line: 1, msg: "multi-panel page must wrap async panels in <Suspense> with their own skeletons" });
  }
  return { violations: v, signatures: sigs };
}

export function run(root = ROOT, manifestOverride?: Manifest | null, pinsOverride?: ParityPins | null) {
  const { dashboard, shared } = enumerate(root);
  const violations: Violation[] = [];
  const inventory: Record<string, Entry & { metrics: Metrics; lines: number }> = {};
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
  const mkEntry = (rel: string, tier: Entry["tier"]) => {
    const src = read(rel);
    const c = classify(rel, src);
    const scan = tier === "dashboard" ? scanSource(src, rel) : { violations: [], metrics: scanSource(src, rel).metrics };
    violations.push(...scan.violations);
    inventory[rel] = { path: rel, tier, ...c, metrics: scan.metrics, lines: src.split("\n").length };
  };
  dashboard.forEach((f) => mkEntry(f, "dashboard"));
  shared.forEach((f) => mkEntry(f, "shared"));

  // pages need loading.tsx
  for (const f of dashboard.filter((x) => /^app\/\(dashboard\)\/.*\/page\.tsx$/.test(x) || x === "app/(dashboard)/page.tsx")) {
    const dir = path.posix.dirname(f);
    const has = fs.existsSync(path.join(root, dir, "loading.tsx"));
    const src = read(f);
    const alias = isAliasPage(src);
    if (!has && !alias && !ALLOWLIST[`no-loading|${f}`]) violations.push({ rule: "no-loading", file: f, line: 1, msg: "page has no sibling loading.tsx (add one mirroring the layout, or allowlist an alias/redirect)" });
  }

  const sk = checkSkeletons(root, dashboard, pinsOverride);
  violations.push(...sk.violations);

  // manifest
  const manifest = manifestOverride !== undefined ? manifestOverride : loadManifest(root);
  if (!manifest) violations.push({ rule: "manifest-missing", file: "docs/dashboard-coverage-manifest.json", line: 1, msg: "manifest missing (run with --write-manifest after review)" });
  else {
    const byPath = new Map(manifest.files.map((e) => [e.path, e]));
    for (const e of Object.values(inventory)) {
      const m = byPath.get(e.path);
      if (!m) violations.push({ rule: "not-in-manifest", file: e.path, line: 1, msg: `${e.tier} file is not listed in the coverage manifest (review it, then --write-manifest)` });
      else if (m.kind !== e.kind || m.runtime !== e.runtime || m.tier !== e.tier) violations.push({ rule: "manifest-drift", file: e.path, line: 1, msg: `classification changed: manifest ${m.tier}/${m.kind}/${m.runtime} vs actual ${e.tier}/${e.kind}/${e.runtime}` });
    }
    for (const m of manifest.files) if (!inventory[m.path]) violations.push({ rule: "manifest-stale", file: m.path, line: 1, msg: "manifest lists a file that no longer exists / is no longer in the dashboard tree" });
  }
  const filtered = violations.filter((x) => !ALLOWLIST[`${x.rule}|${x.file}`]);
  return { violations: filtered, inventory, signatures: sk.signatures };
}

const isMain = process.argv[1] && norm(path.resolve(process.argv[1])) === norm(fileURLToPathSafe());
function fileURLToPathSafe() {
  return fileURLToPath(import.meta.url);
}

if (isMain) {
  const args = process.argv.slice(2);
  const { violations, inventory } = run();
  if (args.includes("--write-manifest")) {
    const files = Object.values(inventory).map(({ path: p, tier, kind, runtime }) => ({ path: p, tier, kind, runtime })).sort((a, b) => a.path.localeCompare(b.path));
    const out: Manifest = { generatedBy: "scripts/checks/check-dashboard-coverage.mts --write-manifest", note: "Reviewed dashboard files. A file under app/(dashboard), components/dashboard, or imported by them must be listed here (with its classification) or check:dashboard fails. Regenerate only after reviewing new files against docs/DASHBOARD-DESIGN-SYSTEM.md.", files };
    fs.writeFileSync(path.join(ROOT, "..", "docs", "dashboard-coverage-manifest.json"), JSON.stringify(out, null, 1) + "\n");
    console.log(`manifest written: ${files.length} files`);
  }
  if (args.includes("--write-parity")) {
    const { signatures } = run(ROOT, undefined, null);
    const routes = Object.fromEntries(Object.entries(signatures).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(path.join(ROOT, "..", "docs", "dashboard-skeleton-parity.json"), JSON.stringify({ note: "Pinned skeleton signatures (header / table column counts / stat counts / charts / section cards / save bar) of each page loading.tsx, reviewed against the populated page. Regenerate with --write-parity after review.", routes }, null, 1) + "\n");
    console.log("parity pins written: " + Object.keys(routes).length + " routes");
  }
  if (args.includes("--json")) {
    fs.writeFileSync((args.find((a) => a.startsWith("--out="))?.slice(6) ?? "inventory.json"), JSON.stringify({ inventory, violations }, null, 1));
    console.log(`inventory: ${Object.keys(inventory).length} files, ${violations.length} violations`);
  } else {
    const d = Object.values(inventory).filter((e) => e.tier === "dashboard").length;
    const s = Object.values(inventory).length - d;
    for (const x of violations) console.log(`${x.file}:${x.line} [${x.rule}] ${x.msg}`);
    console.log(`check-dashboard-coverage: ${d} dashboard files, ${s} shared deps, violations=${violations.length}`);
    if (violations.length && !args.includes("--write-manifest")) process.exit(1);
  }
}
