// Module 17.16 section 5: the Checks tab engine. Advisory only (nothing here blocks saving or publishing). Pure and DOM-independent: it reads the editor
// document, the registry specs and the existing helpers (computeBlockWarnings, computePageBlockWarnings, sectionsMissingAlt). No React, no DOM, no network.
import { computeBlockWarnings } from "@/lib/cms/blocks/block-warnings";
import { computePageBlockWarnings, MAX_VIDEOS_PER_PAGE_HINT } from "@/lib/cms/blocks/page-warnings";
import type { PageKey } from "@/lib/cms/shared";
import type { EditorDoc } from "./commands";
import { blockTypeOfKey, specsInDoc } from "./doc-map";
import { sectionsMissingAlt } from "./image-tools";
import { isSafeLink } from "@/lib/cms/links";
import type { StringId } from "./strings";

export type CheckKind =
  | "alt" | "contrast" | "heading-empty" | "heading-order" | "link-label" | "tap-target"
  | "seo-title" | "seo-description" | "perf-videos" | "perf-few-items" | "perf-big";
export type CheckGroup = "accessibility" | "seo" | "performance";

export interface CheckIssue {
  id: string;
  kind: CheckKind;
  group: CheckGroup;
  /** The block to select for "Show me" (absent for page-level checks). */
  key?: string;
  /** The field to focus, when there is one. */
  field?: string;
  messageId: StringId;
  vars?: Record<string, string | number>;
}

export interface SeoInput { title: string; description: string }
export const SEO_TITLE_RANGE = [30, 60] as const;
export const SEO_DESC_RANGE = [70, 160] as const;

const GROUP_OF: Record<CheckKind, CheckGroup> = {
  alt: "accessibility", contrast: "accessibility", "heading-empty": "accessibility", "heading-order": "accessibility", "link-label": "accessibility", "tap-target": "accessibility",
  "seo-title": "seo", "seo-description": "seo", "perf-videos": "performance", "perf-few-items": "performance", "perf-big": "performance",
};

const NO_HEADING = new Set(["divider"]);
/** [label field, href field] pairs of the registry blocks and the core hero. */
const LINK_PAIRS: [string, string][] = [["buttonLabel", "buttonHref"], ["secondaryLabel", "secondaryHref"]];

function markdownHeadingLevels(body: string): number[] {
  const out: number[] = [];
  for (const line of body.split(/\r?\n/)) {
    const m = /^(#{1,6})\s+\S/.exec(line);
    if (m) out.push(m[1].length);
  }
  return out;
}

export function seoIssues(seo: SeoInput | null | undefined): CheckIssue[] {
  if (!seo) return [];
  const out: CheckIssue[] = [];
  const tl = seo.title.trim().length;
  const dl = seo.description.trim().length;
  if (tl === 0) out.push({ id: "seo-title", kind: "seo-title", group: "seo", messageId: "checks.seo.titleMissing" });
  else if (tl < SEO_TITLE_RANGE[0] || tl > SEO_TITLE_RANGE[1]) out.push({ id: "seo-title", kind: "seo-title", group: "seo", messageId: tl < SEO_TITLE_RANGE[0] ? "checks.seo.titleShort" : "checks.seo.titleLong", vars: { n: tl, min: SEO_TITLE_RANGE[0], max: SEO_TITLE_RANGE[1] } });
  if (dl === 0) out.push({ id: "seo-description", kind: "seo-description", group: "seo", messageId: "checks.seo.descMissing" });
  else if (dl < SEO_DESC_RANGE[0] || dl > SEO_DESC_RANGE[1]) out.push({ id: "seo-description", kind: "seo-description", group: "seo", messageId: dl < SEO_DESC_RANGE[0] ? "checks.seo.descShort" : "checks.seo.descLong", vars: { n: dl, min: SEO_DESC_RANGE[0], max: SEO_DESC_RANGE[1] } });
  return out;
}

/** Every advisory about the current document. Hidden blocks are skipped (visitors never see them). */
export function computeChecks(pageKey: PageKey, doc: EditorDoc, opts: { seo?: SeoInput | null; label?: (key: string) => string } = {}): CheckIssue[] {
  const out: CheckIssue[] = [];
  const label = opts.label ?? ((k: string) => k);
  const visible = (k: string) => !doc.hidden.includes(k);
  const push = (i: Omit<CheckIssue, "group" | "id"> & { idSuffix?: string }) => {
    const { idSuffix, ...rest } = i;
    out.push({ ...rest, group: GROUP_OF[i.kind], id: `${i.kind}:${i.key ?? "page"}${idSuffix ? `:${idSuffix}` : ""}` });
  };

  // missing image descriptions (the block's main image and gallery / quote list images)
  for (const key of sectionsMissingAlt(doc)) if (visible(key)) push({ kind: "alt", key, field: "image", messageId: "checks.alt", vars: { name: label(key) } });
  for (const spec of specsInDoc(pageKey, doc)) {
    const f = doc.fields[spec.key] ?? {};
    if (!visible(spec.key)) continue;
    for (let i = 0; i < 20; i++) {
      const img = f[`list:images:${i}:image`];
      if (img === undefined) break;
      if (img && f[`list:images:${i}:decorative`] !== "1" && !(f[`list:images:${i}:alt`] ?? "").trim()) push({ kind: "alt", key: spec.key, field: `list:images:${i}:image`, idSuffix: String(i), messageId: "checks.altItem", vars: { name: label(spec.key), n: i + 1 } });
    }
  }

  for (const spec of specsInDoc(pageKey, doc)) {
    const key = spec.key;
    if (!visible(key)) continue;
    const f = doc.fields[key] ?? {};
    const type = blockTypeOfKey(doc.blocks, key) ?? key;
    // empty heading
    if (!NO_HEADING.has(type) && key in doc.fields && (f.headline ?? "").trim() === "") push({ kind: "heading-empty", key, field: "headline", messageId: "checks.headingEmpty", vars: { name: label(key) } });
    // heading order: a Markdown sub-heading may not jump more than one level below the section heading (an h2)
    if (typeof f.body === "string" && f.body) {
      let prev = 2;
      for (const lvl of markdownHeadingLevels(f.body)) {
        if (lvl > prev + 1) { push({ kind: "heading-order", key, field: "body", messageId: "checks.headingOrder", vars: { name: label(key), from: prev, to: lvl } }); break; }
        prev = lvl;
      }
      for (const m of f.body.matchAll(/\[\s*\]\(([^)]*)\)/g)) { void m; push({ kind: "link-label", key, field: "body", idSuffix: "md", messageId: "checks.linkLabel", vars: { name: label(key) } }); break; }
    }
    // a button / link with an address but no words (or words but no usable address)
    for (const [lab, href] of LINK_PAIRS) {
      if (!(lab in f) && !(href in f)) continue;
      const l = (f[lab] ?? "").trim();
      const h = (f[href] ?? "").trim();
      if (h && !l) push({ kind: "link-label", key, field: lab, idSuffix: lab, messageId: "checks.linkLabel", vars: { name: label(key) } });
      else if (l && h && !isSafeLink(h)) push({ kind: "link-label", key, field: href, idSuffix: href, messageId: "checks.linkBad", vars: { name: label(key) } });
    }
    for (let i = 0; i < 20; i++) {
      const h = f[`list:items:${i}:href`];
      if (h === undefined) break;
      if (h.trim() && !(f[`list:items:${i}:title`] ?? "").trim()) push({ kind: "link-label", key, field: `list:items:${i}:href`, idSuffix: `item${i}`, messageId: "checks.linkLabel", vars: { name: label(key) } });
    }
    // contrast + tap target from the block's style
    const style = doc.style?.[key];
    if (style) {
      const warns = computeBlockWarnings(type, style);
      if (warns.length) push({ kind: "contrast", key, messageId: "checks.contrast", vars: { name: label(key) } });
      const btn = (style as { button?: { variant?: string } }).button;
      if (btn?.variant === "link") push({ kind: "tap-target", key, messageId: "checks.tapTarget", vars: { name: label(key) } });
    }
  }

  // performance hints (page-level)
  const asBlocks = doc.order.map((k) => {
    const f = doc.fields[k] ?? {};
    const n = (list: string, field: string) => { let c = 0; while (`list:${list}:${c}:${field}` in f) c++; return c; };
    const type = blockTypeOfKey(doc.blocks, k) ?? k;
    const body = JSON.stringify({ images: new Array(n("images", "image")).fill(0), items: new Array(Math.max(n("items", "question"), n("items", "title"), n("items", "text"))).fill(0) });
    return { type, isVisible: visible(k), body, key: k };
  });
  for (const w of computePageBlockWarnings(asBlocks)) {
    if (w.code === "too_many_videos") push({ kind: "perf-videos", messageId: "checks.perf.videos", vars: { n: asBlocks.filter((b) => b.type === "video" && b.isVisible).length, max: MAX_VIDEOS_PER_PAGE_HINT } });
  }
  for (const b of asBlocks) {
    if (!b.isVisible) continue;
    const w = computePageBlockWarnings([b]).find((x) => x.code !== "too_many_videos");
    if (w) push({ kind: "perf-few-items", key: b.key, idSuffix: w.code, messageId: "checks.perf.fewItems", vars: { name: label(b.key) } });
  }
  if (doc.order.filter(visible).length > 30) push({ kind: "perf-big", messageId: "checks.perf.long", vars: { n: doc.order.filter(visible).length } });

  out.push(...seoIssues(opts.seo));
  return out;
}

export const groupChecks = (issues: readonly CheckIssue[]): Record<CheckGroup, CheckIssue[]> => ({
  accessibility: issues.filter((i) => i.group === "accessibility"),
  seo: issues.filter((i) => i.group === "seo"),
  performance: issues.filter((i) => i.group === "performance"),
});
