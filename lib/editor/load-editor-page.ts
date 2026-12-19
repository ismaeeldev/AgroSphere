import "server-only";
import { withTenantContext } from "@/lib/auth-db";
import { computeLiveLayoutHash, layoutVersionOf, loadPageEditor, parseLayoutDraft } from "@/lib/cms/content-service";
import { CMS_LOCALE, GLOBAL_PAGE_KEY, PAGE_LABELS, PAGE_ROUTES, SECTION_INVENTORY, isPageKey, type PageKey } from "@/lib/cms/shared";
import { EDIT_MODE_PAGES } from "@/lib/cms/edit-attrs";
import type { EditorDoc } from "./commands";
import { buildEditorDoc, blockTypeOfKey, type ExtraBlockRow } from "./doc-map";
import { customPageExists, listCustomPages } from "@/lib/cms/custom-pages";
import { isCustomPageKey } from "@/lib/cms/custom-pages-shared";
import type { LayoutBase } from "./page-save";

// Module 17.2: what the shell needs to boot. READ-ONLY (never takes the layout row lock, never writes). The values below are exactly what
// POST publish-page wants back (17.17 section 5): expectedVersions, draftLayoutVersion, liveLayoutHash.
export interface EditorSectionSummary {
  key: string;
  label: string;
  hasDraft: boolean;
}

export interface EditorBootData {
  pageKey: PageKey;
  pages: { key: PageKey; label: string; path: string; custom?: boolean }[];
  /** 17.6: the tenant's plan tier (Library gating: blocks whose minPlan is higher are disabled with the reason). Unknown = nothing is greyed out. */
  plan: string | null;
  sections: EditorSectionSummary[];
  doc: EditorDoc;
  publishContext: {
    expectedVersions: Record<string, string | number>;
    draftLayoutVersion: string;
    liveLayoutHash: string;
  };
  /** What the server holds for the draft layout (the autosave baseline). */
  layoutBase: LayoutBase;
  /** Newest write time (ms) of this page's draft rows and layout draft: a localStorage mirror older than this is stale (17.9 restore prompt). */
  serverUpdatedAt: number;
}

// 17.3: the canvas edits Home and About only (more pages arrive with 17.10); any other page in the URL falls back to Home.
export function resolveEditorPageKey(v: string | undefined): PageKey {
  if (v === GLOBAL_PAGE_KEY) return GLOBAL_PAGE_KEY as PageKey; // 17.10 10.4: the shared header / footer; the canvas shows the storefront home with those regions selectable
  if (isCustomPageKey(v)) return v as PageKey; // 17.11: existence for THIS tenant is checked by resolveEditorPageKeyFor before the boot data is loaded
  return isPageKey(v) && (EDIT_MODE_PAGES as readonly string[]).includes(v) ? v : "home";
}

/** The page key for a request: a custom page only when it exists for this tenant, else the built-in rules (unknown falls back to Home). */
export async function resolveEditorPageKeyFor(tenantId: string, v: string | undefined): Promise<PageKey> {
  if (isCustomPageKey(v)) return (await customPageExists(tenantId, v)) ? (v as PageKey) : "home";
  return resolveEditorPageKey(v);
}

export async function loadEditorBoot(tenantId: string, pageKey: PageKey): Promise<EditorBootData> {
  const dto = await loadPageEditor(tenantId, pageKey);
  const { layoutRow, liveRows, allKeys, otherRows } = await withTenantContext(tenantId, async (tx) => {
    const layoutRows = await tx.$queryRaw<{ json: unknown; updatedAt: Date }[]>`SELECT "json", "updatedAt" FROM "PageLayoutDraft" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey}`;
    const rows = await tx.sectionContent.findMany({
      where: { tenantId, pageKey, locale: CMS_LOCALE },
      select: { sectionKey: true, order: true, isVisible: true, publishedAt: true, supersededAt: true },
    });
    const coreKeys = SECTION_INVENTORY[pageKey].map((s) => s.key);
    const others = await tx.sectionContent.findMany({ where: { tenantId, pageKey, locale: CMS_LOCALE, supersededAt: null, sectionKey: { notIn: coreKeys } } });
    return { layoutRow: layoutRows[0], liveRows: rows, allKeys: rows.filter((r) => r.supersededAt === null), otherRows: others };
  });
  const layoutVersion = layoutVersionOf(layoutRow);
  const layout = parseLayoutDraft(layoutRow?.json);
  const specs = new Map(SECTION_INVENTORY[pageKey].map((s) => [s.key, s]));
  const sections = dto.sections.map((s) => ({ key: s.sectionKey, label: specs.get(s.sectionKey)?.label ?? s.sectionKey, hasDraft: s.draft !== null }));
  const expectedVersions: Record<string, string | number> = {};
  for (const s of dto.sections) expectedVersions[s.sectionKey] = s.draft ? s.draft.contentVersion : "none";
  const hidden = liveRows.filter((r) => r.publishedAt !== null && r.supersededAt === null && r.isVisible === false).map((r) => r.sectionKey);
  // other (non-built-in) blocks of this page: unknown to the canvas document but part of "every block exactly once" in a saved layout
  const extraKeys = [...new Set(allKeys.filter((r) => !specs.has(r.sectionKey)).sort((a, b) => a.order - b.order).map((r) => r.sectionKey))];
  // 17.6: stored registry blocks (rich-text, gallery, ...) are part of the document: hydrate them from their draft row, else the live row.
  const extraRows: ExtraBlockRow[] = [];
  for (const key of extraKeys) {
    const type = blockTypeOfKey(undefined, key);
    if (!type) continue;
    const rows = otherRows.filter((r) => r.sectionKey === key);
    const draft = rows.find((r) => r.publishedAt === null);
    const live = rows.find((r) => r.publishedAt !== null && r.supersededAt === null);
    const row = draft ?? live;
    if (!row) continue;
    extraRows.push({ key, type, row, added: !live, order: row.order });
    expectedVersions[key] = draft ? draft.contentVersion : "none";
  }
  const doc = buildEditorDoc(pageKey, dto, layout, hidden, extraRows);
  const custom = await listCustomPages(tenantId).catch(() => ({ pages: [], cap: null }));
  const tenantRow = await withTenantContext(tenantId, (tx) => tx.tenant.findUnique({ where: { id: tenantId }, select: { plan: true } })).catch(() => null);
  let serverUpdatedAt = layoutRow ? new Date(layoutRow.updatedAt).getTime() : 0;
  for (const sec of dto.sections) for (const v of [sec.draft, sec.live]) if (v) serverUpdatedAt = Math.max(serverUpdatedAt, new Date(v.updatedAt).getTime() || 0);
  return {
    serverUpdatedAt,
    pageKey,
    pages: EDIT_MODE_PAGES.map((k): EditorBootData["pages"][number] => ({ key: k, label: PAGE_LABELS[k], path: PAGE_ROUTES[k] })).concat([{ key: GLOBAL_PAGE_KEY as PageKey, label: "Header & footer", path: "/" }]).concat(custom.pages.map((p): EditorBootData["pages"][number] => ({ key: p.pageKey as PageKey, label: p.title, path: p.path, custom: true }))),
    plan: tenantRow?.plan ?? null,
    sections,
    doc,
    publishContext: { expectedVersions, draftLayoutVersion: layoutVersion, liveLayoutHash: computeLiveLayoutHash(liveRows) },
    layoutBase: { slots: layout?.slots ?? {}, hidden: layout?.hidden ?? [], removed: layout?.removed ?? [], extraKeys, version: layoutVersion },
  };
}
