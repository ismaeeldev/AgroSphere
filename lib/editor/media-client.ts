// Module 17.5: thin client for GET / DELETE /api/dashboard/media (the server contract lives in lib/cms/media-service.ts). Types are re-declared (client-safe, no server import).
export interface MediaUsageLocation { kind: string; state: string; pageKey?: string; sectionKey?: string; label?: string }
export interface MediaItemView {
  id: string;
  url: string;
  bytes: number;
  width: number | null;
  height: number | null;
  avgColor?: string | null;
  createdAt: string;
  usage: { live: number; draft: number; historyOnly: boolean; other: number; locations: MediaUsageLocation[] };
}
export interface MediaPageView { items: MediaItemView[]; next: string | null; quota: { usedBytes: number; capBytes: number } }
export type DeleteOutcome = { kind: "deleted" } | { kind: "in_use"; locations: MediaUsageLocation[]; historyOnly: boolean } | { kind: "error" };

export const usedPlaces = (u: MediaItemView["usage"]): number => u.live + u.draft + u.other;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

/** url -> stored average colour of every library image seen so far (null = known to be unknown). The Style tab reads it for the readability check. */
const avgByUrl = new Map<string, string | null>();
export const knownAvgColor = (url: string | undefined): string | null | undefined => (url ? avgByUrl.get(url) : undefined);
export const rememberAvgColors = (items: readonly Pick<MediaItemView, "url" | "avgColor">[]): void => { for (const it of items) avgByUrl.set(it.url, it.avgColor ?? null); };

export async function fetchMedia(opts: { cursor?: string | null; q?: string }, f: typeof fetch = fetch): Promise<MediaPageView | null> {
  const sp = new URLSearchParams();
  if (opts.cursor) sp.set("cursor", opts.cursor);
  if (opts.q) sp.set("q", opts.q);
  try {
    const res = await f(`/api/dashboard/media${sp.size ? `?${sp}` : ""}`, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const page = (await res.json()) as MediaPageView;
    rememberAvgColors(page.items ?? []);
    return page;
  } catch {
    return null;
  }
}

export async function deleteMedia(id: string, freeHistory = false, f: typeof fetch = fetch): Promise<DeleteOutcome> {
  try {
    const res = await f(`/api/dashboard/media/${encodeURIComponent(id)}${freeHistory ? "?freeHistory=1" : ""}`, { method: "DELETE" });
    if (res.status === 204) return { kind: "deleted" };
    if (res.status === 409) {
      const b = (await res.json().catch(() => null)) as { error?: { locations?: MediaUsageLocation[]; historyOnly?: boolean } } | null;
      return { kind: "in_use", locations: b?.error?.locations ?? [], historyOnly: !!b?.error?.historyOnly };
    }
    return { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}
