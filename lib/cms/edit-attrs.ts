// Module 17 step 3 (17.3 "Edit mode on the storefront"): the ONLY place that decides which `data-cms-*` attributes exist.
// Pure and server-side: the storefront page builds a `SectionEdit` per section ONLY when isEditModeFor(tenantId) is true and passes it down as
// a prop; in visitor rendering the prop is `undefined` and the primitives in components/storefront/edit/* add nothing at all.
// Every attribute NAME is a fixed constant; every attribute VALUE is a registry key (section/field/list names), a fixed enum member or an
// integer index. Tenant-authored content (text, urls, labels) never reaches an attribute (17.17 section 9.3).

import { getSectionSpec } from "./blocks/registry";
import { BODY_TEXT_MAX, HEADLINE_MAX, SUBHEADLINE_MAX, type PageKey } from "./shared";

/** Pages that carry edit-mode wrappers in 17.3 (Home and About only; more pages arrive with 17.10). */
export const EDIT_MODE_PAGES = ["home", "about", "products", "case-studies", "nearby-help", "precision-dose", "bundles", "diagnose", "product-detail", "bundle-detail", "login", "signup", "forgot-password", "reset-password", "verify-email", "profile", "profile-orders", "returns", "policy-privacy", "policy-terms", "not-found", "cart", "checkout", "checkout-success"] as const satisfies readonly PageKey[];
export type EditModePage = (typeof EDIT_MODE_PAGES)[number];

/** Closed enum of the field kinds a bridge can see in `data-cms-kind`. */
export const EDIT_FIELD_KINDS = ["text", "textarea", "markdown", "icon", "image"] as const;
export type EditFieldKind = (typeof EDIT_FIELD_KINDS)[number];

/** Closed enum of live (non-SectionContent) Home regions, rendered as locked blocks. */
export const LOCKED_KINDS = ["categories", "products", "stats", "bundles"] as const;
export type LockedKind = (typeof LOCKED_KINDS)[number];

/** Section / block keys must match this (17.17 section 9.3). */
export const BLOCK_KEY_RE = /^[a-z0-9-]{1,64}$/;
/** Field and list names come from the registry (camelCase identifiers); anything else is refused. */
const NAME_RE = /^[a-zA-Z][a-zA-Z0-9]{0,39}$/;

export type { EditAttrs, SectionEdit } from "./edit-lookup";
import type { EditAttrs, SectionEdit } from "./edit-lookup";
export { attrsFor } from "./edit-lookup";

function field(kind: EditFieldKind, name: string, max?: number): EditAttrs {
  return { "data-cms-field": name, "data-cms-kind": kind, ...(max ? { "data-cms-max": String(max) } : {}) };
}

/** Field name -> attributes for one section, derived ONLY from the registry spec (+ list lengths as integers). Throws on an unknown page/section (a code bug). */
/**
 * `listIndex[list][j]` is the STORED index of the item displayed at position j (the storefront filters some items, e.g. seeded samples, and
 * appends live ones), or -1 for a live item that is not stored (it gets no attributes). Field names use the DISPLAY position j (what the
 * component knows); the attribute VALUE carries the stored index (what the editor must patch). Plain numbers `listCounts[list]` mean identity mapping.
 */
export type ListIndexMap = Record<string, readonly number[]>;

export function buildSectionEdit(pageKey: EditModePage | "global", sectionKey: string, listCounts: Record<string, number> = {}, listIndex: ListIndexMap = {}): SectionEdit {
  // 17.10 10.4: "global" = the shared header / footer sections (lib/cms/nav-model.ts), rendered by the storefront layout on EVERY page.
  if (pageKey !== "global" && !(EDIT_MODE_PAGES as readonly string[]).includes(pageKey)) throw new Error(`edit mode is not wired for page ${pageKey}`);
  const spec = BLOCK_KEY_RE.test(sectionKey) ? getSectionSpec(pageKey as PageKey, sectionKey) : undefined;
  if (!spec) throw new Error(`unknown section ${pageKey}/${sectionKey}`);
  const fields: Record<string, EditAttrs> = {
    headline: field("text", "headline", HEADLINE_MAX),
    subheadline: field("textarea", "subheadline", SUBHEADLINE_MAX),
  };
  if (spec.bodyMode === "text") fields.body = field("markdown", "body", BODY_TEXT_MAX);
  if (spec.hasImage) fields.image = field("image", "image");
  for (const f of spec.bodyFields) {
    if (!NAME_RE.test(f.key)) throw new Error(`bad field name ${f.key}`);
    fields[f.key] = field(f.kind === "textarea" ? "textarea" : f.kind, f.key, f.max);
  }
  for (const l of spec.lists) {
    if (!NAME_RE.test(l.key)) throw new Error(`bad list name ${l.key}`);
    const map = listIndex[l.key];
    const n = Math.max(0, Math.min(map ? map.length : Math.trunc(listCounts[l.key] ?? 0) || 0, l.max + 8));
    for (let j = 0; j < n; j++) {
      const stored = map ? map[j] : j;
      if (!Number.isInteger(stored) || stored < 0 || stored >= l.max) continue; // live (unstored) item: no attributes
      fields[`item:${l.key}:${j}`] = { "data-cms-item": `${l.key}:${stored}` };
      for (const f of l.fields) {
        if (!NAME_RE.test(f.key)) throw new Error(`bad field name ${f.key}`);
        fields[`list:${l.key}:${j}:${f.key}`] = field(f.kind === "textarea" ? "textarea" : f.kind, `list:${l.key}:${stored}:${f.key}`, f.max);
      }
    }
  }
  return {
    block: { "data-cms-block": "", "data-cms-page": pageKey, "data-cms-section": sectionKey, "data-cms-block-type": sectionKey },
    fields,
  };
}

export function lockedAttrs(kind: LockedKind): EditAttrs {
  if (!(LOCKED_KINDS as readonly string[]).includes(kind)) throw new Error(`unknown locked kind ${kind}`);
  return { "data-cms-locked": kind };
}
