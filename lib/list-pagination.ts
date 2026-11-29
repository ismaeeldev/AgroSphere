// Pure pagination helpers (no "use client"), so server pages can call them. The client components in
// components/dashboard/lists/UrlPagination.tsx re-export these.
export const PAGE_SIZES = [10, 25, 50, 100] as const;
export const MAX_PAGE_SIZE = 100;

export function clampPage(page: number, pageCount: number): number {
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(Math.floor(page), Math.max(1, pageCount));
}

export function parsePageParams(sp: { get(k: string): string | null }, defaults = { pageSize: 25 }): { page: number; pageSize: number } {
  const p = Number.parseInt(sp.get("page") ?? "", 10);
  const s = Number.parseInt(sp.get("pageSize") ?? "", 10);
  const pageSize = (PAGE_SIZES as readonly number[]).includes(s) ? s : Math.min(defaults.pageSize, MAX_PAGE_SIZE);
  return { page: Number.isFinite(p) && p >= 1 ? p : 1, pageSize };
}

/** "1-25 of 312" (an empty list reads "0 results"). */
export function rangeText(page: number, pageSize: number, total: number): string {
  if (total <= 0) return "0 results";
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return `${from}-${to} of ${total}`;
}
