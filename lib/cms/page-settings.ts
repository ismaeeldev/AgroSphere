// 17.11 / 17.16: read-only "page settings" for the editor's page popover (title, SEO, visibility, menu flag) plus a visibility setter that
// follows setPageEnabled's rules. No new tables: PageConfig is the single source for both visibility and SEO.
import { withTenantContext } from "@/lib/auth-db";
import { versionOfDate } from "./concurrency";
import { isPageKey, isToggleablePageKey, PAGE_LABELS, PAGE_ROUTES, type PageKey } from "./shared";
import { setPageEnabled } from "./theme-service";

export interface PageSettingsDTO {
  pageKey: PageKey;
  /** Human title of the page (what the page list shows). */
  title: string;
  path: string;
  metaTitle: string;
  metaDescription: string;
  ogImage: string | null;
  isEnabled: boolean;
  /** False for structurally mandatory pages (Home, Products, Cart, Profile): they cannot be hidden. */
  canToggleVisibility: boolean;
  /** Whether the page's link appears in the storefront menu: optional pages follow their visibility switch, mandatory pages always show. */
  inMenu: boolean;
  /** One token for SEO + visibility (they share the PageConfig row's updatedAt), sent back as expectedVersion. */
  version: string;
}

export async function readPageSettings(tenantId: string, pageKey: string): Promise<PageSettingsDTO | null> {
  if (!isPageKey(pageKey)) return null;
  const row = await withTenantContext(tenantId, (tx) => tx.pageConfig.findUnique({ where: { tenantId_pageKey: { tenantId, pageKey } } }));
  const toggleable = isToggleablePageKey(pageKey);
  const isEnabled = row?.isEnabled ?? true;
  return {
    pageKey,
    title: PAGE_LABELS[pageKey],
    path: PAGE_ROUTES[pageKey],
    metaTitle: row?.metaTitle ?? "",
    metaDescription: row?.metaDescription ?? "",
    ogImage: row?.ogImage ?? null,
    isEnabled,
    canToggleVisibility: toggleable,
    inMenu: toggleable ? isEnabled : true,
    version: versionOfDate(row?.updatedAt),
  };
}

/** Visibility ("Visible in menu") with an optional stale check; delegates to setPageEnabled (same CHECK-backed rule, same cache invalidation). Null = not toggleable. */
export async function setPageVisibility(tenantId: string, pageKey: string, isEnabled: boolean, expectedVersion?: unknown): Promise<PageSettingsDTO | null> {
  if (!isToggleablePageKey(pageKey)) return null;
  // The stale check runs INSIDE setPageEnabled's transaction as a compare-and-set (atomic); no separate read here.
  if (!(await setPageEnabled(tenantId, pageKey, isEnabled, expectedVersion))) return null;
  return readPageSettings(tenantId, pageKey);
}
