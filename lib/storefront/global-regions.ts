import { unstable_cache } from "next/cache";
import { withTenantContext } from "@/lib/auth-db";
import { isDraftReadFor } from "@/lib/cms/edit-mode";
import { homeContentCacheTag, pageContentCacheTag } from "@/lib/storefront/home-content";
import { storefrontChromeCacheTag } from "@/lib/storefront/chrome-data";
import { GLOBAL_PAGE_KEY, CMS_LOCALE } from "@/lib/cms/shared";
import { parseNavModel, type GlobalRowsInput, type NavModel } from "@/lib/cms/nav-model";

// Module 17 / 17.10 step 10.4: the READ side of the global header / footer (SectionContent pageKey "global", sections header + footer).
// Visitors: ONE cached read per tenant (tags `section-content:{t}:global`, the legacy tenant-wide tag and `storefront-chrome:{t}`; publish revalidates them with
// revalidateTag(..., "max") = stale-while-revalidate, 17.17 s9.6), 5 minute safety net. Editor canvas / preview: the newest non-superseded rows (a draft wins), uncached.
// A tenant that never edited the header / footer has NO rows: `rows` is `{}` and the parsed model is the empty model, so the chrome renders its built-in defaults.
export type GlobalRegions = { rows: GlobalRowsInput; model: NavModel; /** true when the rows are drafts-wins (edit mode / preview) */ draft: boolean };

export const GLOBAL_REGIONS_REVALIDATE_SECONDS = 300;
const NONE: GlobalRowsInput = {};

type Row = { sectionKey: string; body: string | null; publishedAt: Date | null; createdAt: Date };

function pick(rows: Row[], draftWins: boolean): GlobalRowsInput {
  const out: GlobalRowsInput = {};
  for (const key of ["header", "footer"] as const) {
    const mine = rows.filter((r) => r.sectionKey === key);
    const row = draftWins ? mine.find((r) => r.publishedAt === null) ?? mine.find((r) => r.publishedAt !== null) : mine.find((r) => r.publishedAt !== null);
    if (row) out[key] = { body: row.body };
  }
  return out;
}

async function readRows(tenantId: string, draftWins: boolean): Promise<GlobalRowsInput> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.sectionContent.findMany({
      where: { tenantId, pageKey: GLOBAL_PAGE_KEY, locale: CMS_LOCALE, supersededAt: null, sectionKey: { in: ["header", "footer"] }, ...(draftWins ? {} : { publishedAt: { not: null } }) },
      select: { sectionKey: true, body: true, publishedAt: true, createdAt: true },
    })
  );
  return pick(rows, draftWins);
}

/** Never throws: any failure renders the built-in chrome. */
export async function getStorefrontGlobalRegions(tenantId: string): Promise<GlobalRegions> {
  try {
    if (await isDraftReadFor(tenantId)) {
      const rows = await readRows(tenantId, true);
      return { rows, model: parseNavModel(rows), draft: true };
    }
    const rows = await unstable_cache(() => readRows(tenantId, false), ["storefront-global-regions", tenantId], {
      tags: [pageContentCacheTag(tenantId, GLOBAL_PAGE_KEY), homeContentCacheTag(tenantId), storefrontChromeCacheTag(tenantId)],
      revalidate: GLOBAL_REGIONS_REVALIDATE_SECONDS,
    })();
    return { rows, model: parseNavModel(rows), draft: false };
  } catch (err) {
    console.error("[storefront] global regions read failed; built-in header/footer", err instanceof Error ? err.name : "error");
    return { rows: NONE, model: parseNavModel(NONE), draft: false };
  }
}
