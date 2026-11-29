import { headers } from "next/headers";
import { NextRequest } from "next/server";
import { LIST_DEFAULT_PAGE_SIZE, buildListQueryString, parseListParams, type ListParamOptions } from "@/lib/dashboard-list-params";

// Server-first first page for the heavy dashboard lists. The page calls the SAME route handler the client list uses (so the
// response contract, role guard, tenant scoping and query caps are identical), inside the page's own render. That render already
// holds the memoised session/guard reads, so the extra cost is the list query itself rather than a second browser round trip
// after hydration. Any failure returns null and the client list simply fetches as before.
export interface PrefetchedList {
  /** The exact query string the client list will compute for this URL (used to decide whether the data still applies). */
  query: string;
  body: unknown;
}

type RouteGet = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

export function toSearchParams(raw: Record<string, string | string[] | undefined>): URLSearchParams {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) {
    const val = Array.isArray(v) ? v[0] : v;
    if (typeof val === "string") sp.set(k, val);
  }
  return sp;
}

/** Same query string the client hook builds for these list options and extra filter keys. */
export function listQueryFor(sp: URLSearchParams, opts: ListParamOptions, extraKeys: readonly string[] = []): string {
  const parsed = parseListParams(sp, { defaultPageSize: LIST_DEFAULT_PAGE_SIZE, ...opts });
  const extra: Record<string, string> = {};
  for (const k of extraKeys) extra[k] = sp.get(k) ?? "";
  return buildListQueryString(parsed, extra);
}

export async function prefetchList(apiPath: string, query: string, loadRoute: () => Promise<{ GET: unknown }>): Promise<PrefetchedList | null> {
  try {
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost"; // only a placeholder host for the in-process Request; the real host header is always present
    const proto = h.get("x-forwarded-proto") ?? "http";
    const req = new NextRequest(`${proto}://${host}${apiPath}?${query}`, { headers: new Headers(h) });
    const { GET } = await loadRoute();
    const res = await (GET as RouteGet)(req, { params: Promise.resolve({}) });
    if (!res.ok) return null;
    return { query, body: await res.json() };
  } catch {
    return null;
  }
}
