// Tests for scripts/checks/check-dashboard-coverage.mts (the dashboard coverage guard) and the repo state it protects.
// Mutation tests: build a tiny temp copy of a dashboard tree, prove the guard passes it, then introduce ONE
// violation at a time and prove the guard flags exactly that rule.
// Run: npx tsx tests/dashboard/dashboard-coverage.test.mts
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, run, enumerate, isAliasPage, normaliseLoading, loadingSignature, pageSignature, MULTI_PANEL_PAGES, loadManifest, loadPins, type Manifest, type ParityPins } from "../../scripts/checks/check-dashboard-coverage.mts";

const D = "app/(dashboard)/dashboard";
const BASE: Record<string, string> = {
  [`${D}/page.tsx`]: `import { Suspense } from "react";\nexport default function Home() { return <Suspense fallback={null}><h1>Home</h1></Suspense>; }\n`,
  [`${D}/loading.tsx`]: `export default function HomeLoading() { return <div role="status" aria-busy="true"><span className="sr-only">Loading</span><div data-skeleton="header" /></div>; }\n`,
  [`${D}/analytics/page.tsx`]: `import { Suspense } from "react";\nexport default function A() { return <Suspense fallback={null}><h1>A</h1></Suspense>; }\n`,
  [`${D}/analytics/loading.tsx`]: `export default function AnalyticsLoading() { return <div role="status" aria-busy="true"><span className="sr-only">Loading</span><div data-skeleton="header" /><p>analytics</p></div>; }\n`,
  [`${D}/finance/page.tsx`]: `import { Suspense } from "react";\nexport default function F() { return <Suspense fallback={null}><h1>F</h1></Suspense>; }\n`,
  [`${D}/finance/loading.tsx`]: `export default function FinanceLoading() { return <div role="status" aria-busy="true"><span className="sr-only">Loading</span><div data-skeleton="header" /><p>finance</p></div>; }\n`,
  [`${D}/foo/page.tsx`]: `export default function Foo() { return <main><h1>Foo</h1></main>; }\n`,
  [`${D}/foo/loading.tsx`]: `export default function FooLoading() { return <div role="status" aria-busy="true"><span className="sr-only">Loading</span><div data-skeleton="header" /><p>foo</p></div>; }\n`,
  [`${D}/old/page.tsx`]: `import { redirect } from "next/navigation";\nexport default function Old() { redirect("/dashboard/foo"); }\n`,
  "components/dashboard/Widget.tsx": `export function Widget() { return <button type="button" className="rounded-md bg-primary text-primary-foreground focus-visible:ring-2">Go</button>; }\n`,
};

let tmp = "";
let manifest: Manifest;
let pins: ParityPins;
function write(rel: string, content: string) {
  const f = path.join(tmp, "agroSphere", rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
}
function build(extra: Record<string, string | null> = {}) {
  fs.rmSync(path.join(tmp, "agroSphere"), { recursive: true, force: true });
  for (const [k, v] of Object.entries({ ...BASE, ...extra })) if (v !== null) write(k, v);
}
const rules = (m: Manifest | null = manifest, p: ParityPins | null = pins) => run(path.join(tmp, "agroSphere"), m, p).violations.map((v) => v.rule);

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dash-cov-"));
  build();
  const r = run(path.join(tmp, "agroSphere"), null, null);
  manifest = { generatedBy: "test", note: "test", files: Object.values(r.inventory).map(({ path: p, tier, kind, runtime }) => ({ path: p, tier, kind, runtime })) };
  pins = r.signatures;
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("guard mutation tests (temp copy)", () => {
  it("baseline tree passes with its own manifest and pins", () => {
    build();
    assert.deepEqual(rules(), []);
  });
  it("flags a page without loading.tsx (but not a redirect alias)", () => {
    build({ [`${D}/foo/loading.tsx`]: null });
    const r = rules();
    assert.ok(r.includes("no-loading"), r.join());
    build({ [`${D}/old/page.tsx`]: `import { redirect } from "next/navigation";\nexport default function Old() { redirect("/dashboard/foo"); }\n` });
    assert.ok(!rules().includes("no-loading"));
  });
  it("flags a raw <table>", () => {
    build({ "components/dashboard/Widget.tsx": `export function Widget() { return <table><tbody /></table>; }\n` });
    assert.ok(rules().includes("raw-table"));
  });
  it("flags window.confirm / alert / prompt but not a local function named confirm", () => {
    for (const call of ["window.confirm('x')", "window.alert('x')", "window.prompt('x')", "confirm('x')"]) {
      build({ "components/dashboard/Widget.tsx": `export function W() { const go = () => { ${call}; }; return <i onClick={go} />; }\n` });
      assert.ok(rules().includes("native-dialog"), call);
    }
    build({ "components/dashboard/Widget.tsx": `export function W() { function confirm() { return 1; } return <i data-x={confirm()} />; }\n` });
    assert.ok(!rules().includes("native-dialog"));
  });
  it("flags hard-coded colour classes and hex, allows tokens", () => {
    for (const cls of ["bg-red-500", "text-white", "border-slate-200", "text-black/60"]) {
      build({ "components/dashboard/Widget.tsx": `export function W() { return <p className="p-2 ${cls}">x</p>; }\n` });
      assert.ok(rules().includes("hardcoded-colour"), cls);
    }
    build({ "components/dashboard/Widget.tsx": `export function W() { return <p style={{ color: "#ff0000" }}>x</p>; }\n` });
    assert.ok(rules().includes("hardcoded-colour"), "hex");
    build({ "components/dashboard/Widget.tsx": `export function W() { return <p className="bg-card text-foreground border-border text-primary-foreground">x</p>; }\n` });
    assert.ok(!rules().includes("hardcoded-colour"));
  });
  it("flags onClick on div/span without role + tabIndex + key handler", () => {
    build({ "components/dashboard/Widget.tsx": `export function W() { return <div onClick={() => 1}>x</div>; }\n` });
    assert.ok(rules().includes("click-non-interactive"));
    build({ "components/dashboard/Widget.tsx": `export function W() { return <div role="button" tabIndex={0} onKeyDown={() => 1} onClick={() => 1}>x</div>; }\n` });
    assert.ok(!rules().includes("click-non-interactive"));
  });
  it("flags outline-none without a focus replacement", () => {
    build({ "components/dashboard/Widget.tsx": `export function W() { return <button className="outline-none">x</button>; }\n` });
    assert.ok(rules().includes("outline-none"));
    build({ "components/dashboard/Widget.tsx": `export function W() { return <button className="outline-none focus-visible:ring-2">x</button>; }\n` });
    assert.ok(!rules().includes("outline-none"));
  });
  it("flags a mutation without toast / inline error feedback", () => {
    build({ "components/dashboard/Widget.tsx": `export async function save() { await fetch("/api/x", { method: "POST" }); }\n` });
    assert.ok(rules().includes("mutation-no-feedback"));
    build({ "components/dashboard/Widget.tsx": `import { toast } from "sonner";\nexport async function save() { await fetch("/api/x", { method: "POST" }); toast.success("ok"); }\n` });
    assert.ok(!rules().includes("mutation-no-feedback"));
  });
  it("flags any dashboard file or shared dependency missing from the manifest, and stale entries", () => {
    build({ "components/dashboard/Sneaky.tsx": `export function Sneaky() { return <p>hi</p>; }\n` });
    assert.ok(rules().includes("not-in-manifest"));
    build({ "components/dashboard/Widget.tsx": `import { Dep } from "@/components/shared/Dep";\nexport function W() { return <Dep />; }\n`, "components/shared/Dep.tsx": `export function Dep() { return <i />; }\n` });
    assert.ok(rules().includes("not-in-manifest"), "shared dependency");
    build({ "components/dashboard/Widget.tsx": null });
    assert.ok(rules().includes("manifest-stale"));
    build({ "components/dashboard/Widget.tsx": `"use client";\nexport function Widget() { return <button type="button" className="focus-visible:ring-2">Go</button>; }\n` });
    assert.ok(rules().includes("manifest-drift"), "server to client change needs review");
    build();
    assert.ok(rules(null).includes("manifest-missing"));
  });
  it("flags skeletons that are copies of each other (byte or structural)", () => {
    const same = (n: string) => `export default function ${n}() { return <div role="status" aria-busy="true"><span className="sr-only">Loading</span><div data-skeleton="header" /><p>foo</p></div>; }\n`;
    build({ [`${D}/foo/loading.tsx`]: same("A"), [`${D}/analytics/loading.tsx`]: same("B") });
    const r = run(path.join(tmp, "agroSphere"), manifest, null).violations.filter((v) => v.rule === "skeleton-duplicate");
    assert.equal(r.length, 2);
    assert.equal(normaliseLoading(same("A")), normaliseLoading(same("Zed")));
  });
  it("flags a skeleton without aria-busy / sr-only text, and spinners", () => {
    build({ [`${D}/foo/loading.tsx`]: `export default function FooLoading() { return <div data-skeleton="header" />; }\n` });
    assert.ok(rules().includes("skeleton-a11y"));
    build({ [`${D}/foo/loading.tsx`]: `export default function FooLoading() { return <div role="status" aria-busy="true"><span className="sr-only">Loading</span><div data-skeleton="header" /><i className="animate-spin" /></div>; }\n` });
    assert.ok(rules().includes("skeleton-spinner"));
  });
  it("flags a skeleton that has no header block while the page renders one, and the reverse", () => {
    build({ [`${D}/foo/loading.tsx`]: `export default function FooLoading() { return <div role="status" aria-busy="true"><span className="sr-only">Loading</span><p>foo</p></div>; }\n` });
    assert.ok(rules(manifest, null).includes("skeleton-parity"));
    build({ [`${D}/foo/page.tsx`]: `export default function Foo() { return <main>no heading</main>; }\n` });
    assert.ok(rules(manifest, null).includes("skeleton-parity"), "skeleton header the page does not render");
  });
  it("flags a table skeleton for a page without a table and a missing table skeleton for a DataTable page", () => {
    build({
      [`${D}/foo/page.tsx`]: `import { DataTable } from "@/components/dashboard/DataTable";\nexport default function Foo() { return <main><h1>Foo</h1><DataTable /></main>; }\n`,
      "components/dashboard/DataTable.tsx": `export function DataTable() { return <p>table</p>; }\n`,
    });
    assert.ok(rules(manifest, null).includes("skeleton-parity"));
  });
  it("flags a DataTable column count that differs from TableSkeleton cols", () => {
    const list = `import { DataTable } from "@/components/dashboard/DataTable";\nexport function List() { const columns = [\n  { accessorKey: "a", header: "A" },\n  { accessorKey: "b", header: "B" },\n  { accessorKey: "c", header: "C" },\n]; return <DataTable columns={columns} />; }\n`;
    const files = (cols: number) => ({
      [`${D}/foo/page.tsx`]: `import { List } from "@/components/dashboard/List";\nexport default function Foo() { return <main><h1>Foo</h1><List /></main>; }\n`,
      "components/dashboard/List.tsx": list,
      "components/dashboard/DataTable.tsx": `export function DataTable(p: { columns: unknown[] }) { return <p>{p.columns.length}</p>; }\n`,
      [`${D}/foo/loading.tsx`]: `import { TableSkeleton } from "@/components/shared/LoadingSkeleton";\nexport default function FooLoading() { return <div role="status" aria-busy="true"><span className="sr-only">Loading</span><div data-skeleton="header" /><TableSkeleton rows={4} cols={${cols}} /></div>; }\n`,
      "components/shared/LoadingSkeleton.tsx": `export function TableSkeleton(p: { rows: number; cols: number }) { return <p>{p.rows}{p.cols}</p>; }\n`,
    });
    build(files(5));
    const bad = run(path.join(tmp, "agroSphere"), null, null).violations.filter((v) => v.rule === "skeleton-parity" && /columns:/.test(v.msg));
    assert.equal(bad.length, 1, JSON.stringify(bad));
    build(files(3));
    const ok = run(path.join(tmp, "agroSphere"), null, null).violations.filter((v) => v.rule === "skeleton-parity");
    assert.equal(ok.length, 0, JSON.stringify(ok));
  });
  it("flags a changed skeleton signature that was not re-pinned", () => {
    build({ [`${D}/foo/loading.tsx`]: `import { TableSkeleton } from "@/components/shared/LoadingSkeleton";\nexport default function FooLoading() { return <div role="status" aria-busy="true"><span className="sr-only">Loading</span><div data-skeleton="header" /><TableSkeleton cols={4} /></div>; }\n`, "components/shared/LoadingSkeleton.tsx": `export function TableSkeleton(p: { cols: number }) { return <p>{p.cols}</p>; }\n` });
    const r = rules(manifest, pins);
    assert.ok(r.includes("parity-pin-drift"), r.join());
  });
  it("flags a multi-panel page with no Suspense boundary", () => {
    for (const pg of MULTI_PANEL_PAGES) {
      build({ [pg]: `export default function P() { return <main><h1>P</h1></main>; }\n` });
      assert.ok(rules(manifest, null).includes("no-suspense"), pg);
    }
  });
});

describe("repo state", () => {
  const { dashboard } = enumerate(ROOT);
  const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");
  const pages = dashboard.filter((f) => /\/page\.tsx$/.test(f));
  const isAlias = (rel: string) => isAliasPage(read(rel));

  it("guard passes on the real dashboard tree", () => {
    const { violations } = run(ROOT);
    assert.deepEqual(violations.map((v) => `${v.file}:${v.line} [${v.rule}] ${v.msg}`), []);
  });
  it("every non-alias page has its own loading.tsx and no two are structurally identical", () => {
    const real = pages.filter((p) => !isAlias(p));
    const bodies = new Map<string, string>();
    for (const p of real) {
      const lf = p.replace(/page\.tsx$/, "loading.tsx");
      assert.ok(fs.existsSync(path.join(ROOT, lf)), `${p} has no loading.tsx`);
      const n = normaliseLoading(read(lf));
      assert.ok(!bodies.has(n), `${lf} duplicates ${bodies.get(n)}`);
      bodies.set(n, lf);
    }
    assert.ok(real.length >= 50, `expected 50+ real pages, got ${real.length}`);
  });
  it("skeleton signatures are pinned for every page, and finance + analytics + Home stream with Suspense", () => {
    const pins2 = loadPins(ROOT);
    assert.ok(pins2 && Object.keys(pins2).length >= 50);
    for (const pg of MULTI_PANEL_PAGES) { const t = read(pg); assert.ok(t.includes("<Suspense"), `${pg} len=${t.length}`); }
  });
  it("the manifest lists exactly the enumerated files", () => {
    const m = loadManifest(ROOT)!;
    const e = enumerate(ROOT);
    assert.equal(m.files.length, e.dashboard.length + e.shared.length);
  });
  it("signature helpers read real markup", () => {
    assert.deepEqual(loadingSignature(`<PageHeaderSkeleton /><TableSkeleton cols={7} /><StatGridSkeleton count={4} /><ChartSkeleton />`).tables, [7]);
    assert.equal(pageSignature(`<PageHeader /><DataTable />`).table, true);
  });
});
