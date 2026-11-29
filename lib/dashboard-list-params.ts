// Shared list query contract for the tenant Dashboard: ?page=&pageSize=&q=&sort=&dir=&status=
// Page size is capped at 100 (14.8 query caps). Pure and framework-free so API routes, server pages and client
// hooks parse the same way. `paginated` is true only when the caller sent page or pageSize, which lets an API keep
// its legacy full-list response for older callers (backward compatible).

export const LIST_MAX_PAGE_SIZE = 100;
export const LIST_DEFAULT_PAGE_SIZE = 25;
export const LIST_PAGE_SIZES = [10, 25, 50, 100] as const;
export const LIST_MAX_QUERY_LENGTH = 100;
export const LIST_MAX_PAGE = 100_000;

/** Escape LIKE/ILIKE wildcards so a search term is matched literally (Prisma `contains` does NOT escape % _ or \). */
export function likeLiteral(q: string): string {
  return q.replace(/[\\%_]/g, (c) => "\\" + c);
}

export interface ListParams {
  page: number;
  pageSize: number;
  q: string;
  sort: string | null;
  dir: "asc" | "desc";
  status: string | null;
  paginated: boolean;
}

export interface ListParamOptions {
  defaultPageSize?: number;
  /** Allowed sort keys; anything else is ignored (never interpolated into SQL). */
  sorts?: readonly string[];
  defaultSort?: string | null;
  defaultDir?: "asc" | "desc";
  /** Allowed status values; anything else is ignored. */
  statuses?: readonly string[];
}

type Getter = { get(key: string): string | null };

function toInt(v: string | null): number | null {
  if (v === null || v === "") return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

export function parseListParams(sp: Getter, opts: ListParamOptions = {}): ListParams {
  const rawPage = toInt(sp.get("page"));
  const rawSize = toInt(sp.get("pageSize"));
  const base = Math.min(Math.max(1, opts.defaultPageSize ?? LIST_DEFAULT_PAGE_SIZE), LIST_MAX_PAGE_SIZE);
  const pageSize = rawSize !== null && rawSize >= 1 ? Math.min(rawSize, LIST_MAX_PAGE_SIZE) : base;
  // Audit C-009: cap the page so (page-1)*pageSize stays a valid int4 OFFSET (page=99999999999999999999 was a 500 on /products and /customers).
  const page = rawPage !== null && rawPage >= 1 ? Math.min(rawPage, LIST_MAX_PAGE) : 1;
  const q = (sp.get("q") ?? "").trim().slice(0, LIST_MAX_QUERY_LENGTH);
  const sortRaw = sp.get("sort");
  const sort = sortRaw && opts.sorts?.includes(sortRaw) ? sortRaw : (opts.defaultSort ?? null);
  const dirRaw = sp.get("dir");
  const dir = dirRaw === "asc" || dirRaw === "desc" ? dirRaw : (opts.defaultDir ?? "desc");
  const statusRaw = sp.get("status");
  const status = statusRaw && opts.statuses?.includes(statusRaw) ? statusRaw : null;
  return { page, pageSize, q, sort, dir, status, paginated: sp.get("page") !== null || sp.get("pageSize") !== null };
}

export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
}

/** Clamp a requested page to the real page count (an out-of-range ?page= returns the last page, never an empty one). */
export function pageMeta(total: number, page: number, pageSize: number): PageMeta {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  return { page: Math.min(Math.max(1, page), pageCount), pageSize, total, pageCount };
}

/** Slice an already-loaded, already-capped array into one page (for sources that cannot skip/take in SQL). */
export function sliceForPage<T>(rows: readonly T[], page: number, pageSize: number): { rows: T[]; meta: PageMeta } {
  const meta = pageMeta(rows.length, page, pageSize);
  const start = (meta.page - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize), meta };
}

/**
 * The canonical API query string for a list view: page, pageSize, q, sort+dir, status and any extra filter keys, in a fixed
 * order. The client hook (useUrlList) and the server page that prefetches the first page both build it with THIS function, so
 * the server-provided initial data can be matched against the client's own query string exactly.
 */
export function buildListQueryString(
  parsed: Pick<ListParams, "page" | "pageSize" | "q" | "sort" | "dir" | "status">,
  extra: Record<string, string> = {},
): string {
  const q = new URLSearchParams();
  q.set("page", String(parsed.page));
  q.set("pageSize", String(Math.min(parsed.pageSize, LIST_MAX_PAGE_SIZE)));
  if (parsed.q) q.set("q", parsed.q);
  if (parsed.sort) {
    q.set("sort", parsed.sort);
    q.set("dir", parsed.dir);
  }
  if (parsed.status) q.set("status", parsed.status);
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  return q.toString();
}
