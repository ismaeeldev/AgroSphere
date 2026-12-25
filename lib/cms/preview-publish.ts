import { withTenantContext } from "@/lib/auth-db";
import { getImageWarningsTx } from "@/lib/cms/image-warnings";
import { computeLiveLayoutHash, layoutVersionOf, parseLayoutDraft, type PublishPageChange } from "@/lib/cms/content-service";
import { CMS_LOCALE, GLOBAL_PAGE_KEY, type PageKey } from "@/lib/cms/shared";
import { isTenantImageUrl } from "@/lib/case-studies/shared";
import { computeTenantStyleWarnings } from "@/lib/storefront/style-warnings-server";
import { computePageBlockWarnings } from "@/lib/cms/blocks/page-warnings";
import { isCoreSection } from "@/lib/cms/blocks/registry";

// Module 17.9: POST preview-publish-page. READ-ONLY: what "Publish now" would do to this page, computed with plain reads (no row locks, no writes), so the
// dialog can list the changes and the warnings before anything goes live. The authoritative result is still publishPage's own response; this is a preview
// of it (same classification: a draft equal to the live row is "already live", a draft without a live row is "added", a differing draft is "content").
// Warnings never block publishing, except items marked severity "hard_failure" (a section the server would refuse, or text far below readable contrast).

export type PreviewWarning = { code: string; severity: "warning" | "hard_failure"; sectionKey?: string; message: string };
export interface PreviewPublish {
  changes: PublishPageChange[];
  warnings: PreviewWarning[];
  alreadyLive: string[];
  draftLayoutVersion: string;
  liveLayoutHash: string;
  /** The draft token of every section the page has a draft for ("none" otherwise is implied): what publish-page wants as expectedVersions. */
  expectedVersions: Record<string, string | number>;
  /** How many images have no description (the number in "N images have no description"). */
  missingAlt: number;
  /** 17.10 10.4: pending header / footer drafts (empty for the global page itself and when none exist). `globalExpectedVersions` keys are `global:<section>`. */
  globalChanges: PublishPageChange[];
  globalExpectedVersions: Record<string, string | number>;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function canon(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
type Row = { sectionKey: string; order: number; isVisible: boolean; publishedAt: Date | null; supersededAt: Date | null; headline: string | null; subheadline: string | null; body: string | null; imageUrl: string | null; imageAlt: string | null; blockType: string | null; variant: string | null; label: string | null; style: unknown; deviceVisibility: unknown; contentVersion: number };
const same = (a: Row, b: Row) =>
  a.headline === b.headline && a.subheadline === b.subheadline && a.body === b.body && a.imageUrl === b.imageUrl && a.imageAlt === b.imageAlt &&
  a.blockType === b.blockType && a.variant === b.variant && a.label === b.label && canon(a.style) === canon(b.style) && canon(a.deviceVisibility) === canon(b.deviceVisibility);

export async function previewPublishPage(tenantId: string, pageKey: PageKey): Promise<PreviewPublish> {
  return withTenantContext(tenantId, async (tx) => {
    const layoutRows = await tx.$queryRaw<{ json: unknown; updatedAt: Date }[]>`SELECT "json", "updatedAt" FROM "PageLayoutDraft" WHERE "tenantId" = ${tenantId} AND "pageKey" = ${pageKey}`;
    const rows = (await tx.sectionContent.findMany({ where: { tenantId, pageKey, locale: CMS_LOCALE, supersededAt: null } })) as unknown as Row[];
    const layout = parseLayoutDraft(layoutRows[0]?.json);
    const live = new Map<string, Row>();
    const draft = new Map<string, Row>();
    for (const r of rows) (r.publishedAt ? live : draft).set(r.sectionKey, r);

    const removed = new Set(layout?.removed ?? []);
    const changes: PublishPageChange[] = [];
    const alreadyLive: string[] = [];
    const warnings: PreviewWarning[] = [];
    const flagged = new Set<string>();

    // draft layout -> the sequence publish would use (live order where there is no draft layout)
    const liveSeq = [...live.keys()].filter((k) => !removed.has(k)).sort((a, b) => live.get(a)!.order - live.get(b)!.order || (a < b ? -1 : 1));
    const slotted = layout ? Object.values(layout.slots).flat().filter((k) => live.has(k) && !removed.has(k)) : [];
    const draftSeq = slotted.length ? [...slotted, ...liveSeq.filter((k) => !slotted.includes(k))] : liveSeq;
    const hidden = new Set(layout?.hidden ?? []);

    for (const [k, d] of draft) {
      if (removed.has(k)) continue;
      const l = live.get(k);
      if (l && same(d, l)) {
        alreadyLive.push(k);
        continue;
      }
      changes.push({ sectionKey: k, kind: l ? "content" : "added" });
      flagged.add(k);
      const img = d.imageUrl;
      if (img && !(img.startsWith("/") && !img.startsWith("//")) && !isTenantImageUrl(img, tenantId)) {
        warnings.push({ code: "invalid_image", severity: "hard_failure", sectionKey: k, message: "The image is not one of this store's uploads." });
      }
      if (!isCoreSection(pageKey, k) && !d.blockType && !l?.blockType) warnings.push({ code: "invalid_block", severity: "hard_failure", sectionKey: k, message: "This section type is not available on this page." });
    }
    for (const k of removed) if (live.has(k)) changes.push({ sectionKey: k, kind: "removed" });
    if (layout) {
      draftSeq.forEach((k, i) => {
        const l = live.get(k);
        if (!l || flagged.has(k)) return;
        const visibleAfter = !hidden.has(k);
        if (liveSeq[i] !== k || l.isVisible !== visibleAfter) changes.push({ sectionKey: k, kind: "layout" });
      });
    }

    // contrast (17.7): the background photo's average colour comes from the upload record
    const bgUrls = [...draft.values()].map((d) => (isObj(d.style) && isObj(d.style.background) && typeof d.style.background.imageUrl === "string" ? d.style.background.imageUrl : null)).filter((u): u is string => !!u);
    const assets = bgUrls.length ? await tx.uploadedAsset.findMany({ where: { tenantId, url: { in: bgUrls } }, select: { url: true, avgColor: true } }) : [];
    const avg = new Map(assets.map((a) => [a.url, a.avgColor]));
    for (const [k, d] of draft) {
      if (removed.has(k) || !d.style) continue;
      const bg = isObj(d.style) && isObj(d.style.background) && typeof d.style.background.imageUrl === "string" ? d.style.background.imageUrl : null;
      for (const w of await computeTenantStyleWarnings(tenantId, d.style, { avgColor: bg ? avg.get(bg) ?? null : null })) {
        warnings.push({ code: w.code, severity: w.severity, sectionKey: k, message: w.message });
      }
    }
    const img = await getImageWarningsTx(tx, tenantId, pageKey);
    for (const w of img.warnings) warnings.push({ code: w.code, severity: "warning", sectionKey: w.sectionKey, message: w.message });

    // 17.12: page-level advisories (max 2 videos; gallery/FAQ/feature cards with fewer than 3 items) over what would be live after publishing.
    const effective: { type: string; isVisible: boolean; body: string | null }[] = [];
    for (const k of new Set([...live.keys(), ...draft.keys()])) {
      if (removed.has(k)) continue;
      const r = draft.get(k) ?? live.get(k)!;
      const type = r.blockType ?? k;
      if (isCoreSection(pageKey, k) && !r.blockType) continue;
      effective.push({ type, isVisible: r.isVisible && !hidden.has(k), body: r.body });
    }
    for (const w of computePageBlockWarnings(effective)) warnings.push({ code: w.code, severity: "warning", message: w.message });

    const expectedVersions: Record<string, string | number> = {};
    for (const [k, d] of draft) expectedVersions[k] = String(d.contentVersion);
    // 17.10 10.4: the pending global (header / footer) drafts, so the dialog can offer "Also publish header and footer changes".
    const globalChanges: PublishPageChange[] = [];
    const globalExpectedVersions: Record<string, string | number> = {};
    if ((pageKey as string) !== GLOBAL_PAGE_KEY) {
      const grows = (await tx.sectionContent.findMany({ where: { tenantId, pageKey: GLOBAL_PAGE_KEY, locale: CMS_LOCALE, supersededAt: null } })) as unknown as Row[];
      const glive = new Map(grows.filter((r) => r.publishedAt).map((r) => [r.sectionKey, r]));
      for (const d of grows.filter((r) => !r.publishedAt)) {
        globalExpectedVersions[`${GLOBAL_PAGE_KEY}:${d.sectionKey}`] = String(d.contentVersion);
        const l = glive.get(d.sectionKey);
        if (!l || !same(d, l)) globalChanges.push({ sectionKey: d.sectionKey, kind: l ? "content" : "added", scope: "global" });
      }
    }
    return {
      globalChanges,
      globalExpectedVersions,
      changes,
      warnings,
      alreadyLive,
      draftLayoutVersion: layoutVersionOf(layoutRows[0]),
      liveLayoutHash: computeLiveLayoutHash(rows),
      expectedVersions,
      missingAlt: img.missingAlt,
    };
  });
}
