"use client";

import { useCallback, useMemo } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import type { SortingState } from "@tanstack/react-table";
import { LIST_DEFAULT_PAGE_SIZE, buildListQueryString, parseListParams, type ListParamOptions, type ListParams } from "@/lib/dashboard-list-params";

// URL-bound list state for dashboard lists: ?page=&pageSize=&q=&sort=&dir=&status= (plus any extra filter keys).
// Every change goes through router.replace inside a transition, so refresh / back / share keep the view and the
// previous rows stay mounted while the next request is in flight. Changing q, status, sort or pageSize resets page.

export interface UrlListState extends ListParams {
  /** Extra filter keys the page declared (raw strings, "" when absent). */
  extra: Record<string, string>;
  /** Stable query string for the API call (page, pageSize, q, sort, dir, status and extras). */
  queryString: string;
  /** True while a URL navigation transition is pending. */
  pending: boolean;
  /** Merge changes into the URL; null/"" removes a key. */
  set: (patch: Record<string, string | number | null | undefined>) => void;
  /** Replace the whole query string (saved views); page is dropped. */
  apply: (query: string) => void;
  /** Clear q, status, extras, sort and page (keeps pageSize). */
  clearFilters: () => void;
  sorting: SortingState;
  setSorting: (next: SortingState) => void;
}

export function useUrlList(opts: ListParamOptions & { extraKeys?: readonly string[] } = {}): UrlListState {
  const pathname = usePathname();
  const sp = useSearchParams();
  // No navigation is started any more (see `set`), so nothing is ever pending; kept for the consumers of the interface.
  const pending = false;
  const extraKeys = opts.extraKeys ?? [];
  const extraSig = extraKeys.join("|");
  const sortsSig = opts.sorts?.join("|");
  const statusesSig = opts.statuses?.join("|");
  const spString = sp?.toString() ?? "";

  const parsed = useMemo(
    () => parseListParams(new URLSearchParams(spString), { defaultPageSize: LIST_DEFAULT_PAGE_SIZE, ...opts }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spString, opts.defaultPageSize, opts.defaultSort, opts.defaultDir, sortsSig, statusesSig],
  );

  const extra = useMemo(() => {
    const cur = new URLSearchParams(spString);
    const out: Record<string, string> = {};
    for (const k of extraKeys) out[k] = cur.get(k) ?? "";
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spString, extraSig]);

  const queryString = useMemo(() => buildListQueryString(parsed, extra), [parsed, extra]);

  const set = useCallback(
    (patch: Record<string, string | number | null | undefined>) => {
      // Read the LIVE url, not this render's snapshot: two set() calls in one tick (audit From then To) must compose, and
      // history.replaceState updates location synchronously while useSearchParams lags a render behind.
      const next = new URLSearchParams(typeof window === "undefined" ? spString : window.location.search);
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === undefined || v === "") next.delete(k);
        else next.set(k, String(v));
      }
      if (!("page" in patch)) next.delete("page");
      const qs = next.toString();
      // history.replaceState (integrated with the Next router since 14.1: useSearchParams updates) instead of router.replace: the
      // list state lives in the URL for refresh / back / share, but a filter change no longer re-renders the whole server page
      // (layout guard + server-first prefetch) for data the client list fetches through the API anyway.
      window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
    },
    [spString, pathname],
  );

  const apply = useCallback(
    (query: string) => {
      const next = new URLSearchParams(query);
      next.delete("page");
      const qs = next.toString();
      window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
    },
    [pathname],
  );

  const clearFilters = useCallback(() => {
    const patch: Record<string, null> = { q: null, status: null, sort: null, dir: null, page: null };
    for (const k of extraKeys) patch[k] = null;
    set(patch);
  }, [set, extraKeys]);

  const sorting: SortingState = parsed.sort ? [{ id: parsed.sort, desc: parsed.dir === "desc" }] : [];
  const setSorting = useCallback(
    (next: SortingState) => {
      const first = next[0];
      set(first ? { sort: first.id, dir: first.desc ? "desc" : "asc" } : { sort: null, dir: null });
    },
    [set],
  );

  return { ...parsed, extra, queryString, pending, set, apply, clearFilters, sorting, setSorting };
}
