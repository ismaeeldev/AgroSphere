// useUrlList.set must compose two calls made in the same tick (audit From then To), and UrlPagination must not show a stale "Loading...".
// Run: npx tsx tests/dashboard/dashboard-url-list-race.test.mts
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SearchParamsContext, PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { useUrlList, type UrlListState } from "../../components/dashboard/lists/useUrlList";
import { PaginationView } from "../../components/dashboard/lists/UrlPagination";

const ROOT = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").replace(/%20/g, " ");

describe("useUrlList.set", () => {
  it("two set() calls in one tick keep both params (live URL, not the render snapshot)", () => {
    const loc = { search: "" };
    (globalThis as unknown as { window: unknown }).window = {
      location: loc,
      history: { replaceState: (_s: unknown, _t: unknown, url: string) => { loc.search = url.includes("?") ? "?" + url.split("?")[1] : ""; } },
    };
    let list: UrlListState | null = null;
    function Probe() { list = useUrlList({ extraKeys: ["from", "to"] }); return null; }
    renderToString(h(PathnameContext.Provider, { value: "/dashboard/audit" }, h(SearchParamsContext.Provider, { value: new URLSearchParams() as never }, h(Probe))));
    assert.ok(list);
    const l = list as UrlListState;
    l.set({ from: "2026-11-01" });
    l.set({ to: "2026-11-15" }); // same closure, same tick: previously rebuilt from the empty snapshot and dropped `from`
    const q = new URLSearchParams(loc.search);
    assert.equal(q.get("from"), "2026-11-01");
    assert.equal(q.get("to"), "2026-11-15");
    l.set({ q: "abc" });
    assert.equal(new URLSearchParams(loc.search).get("from"), "2026-11-01");
    delete (globalThis as unknown as { window?: unknown }).window;
  });
});

describe("pagination loading note", () => {
  const view = (extra: Record<string, unknown>) => renderToString(h(PaginationView, { page: 1, pageSize: 25, total: 12, onPage() {}, onPageSize() {}, ...extra })).replace(/<!-- -->/g, "");
  it("a pending transition alone (loading=false) never prints Loading...; the real fetch does", () => {
    assert.doesNotMatch(view({ pending: true, loading: false }), /Loading\.\.\./);
    assert.match(view({ pending: true, loading: true }), /Loading\.\.\./);
    assert.doesNotMatch(view({}), /Loading\.\.\./);
  });
  it("UrlPagination passes only the fetch state as loading", () => {
    assert.match(readFileSync(join(ROOT, "components/dashboard/lists/UrlPagination.tsx"), "utf8"), /loading=\{busy\}/);
  });
});
