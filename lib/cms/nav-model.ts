// Module 17 / 17.10 step 10.4: the global header (navbar) and footer MODEL. Pure and client-safe (no server imports), so the editor, the save validators, the
// storefront renderers and the tests all use the SAME parser.
//
// Storage: SectionContent rows with pageKey = "global" and sectionKey "header" | "footer" (bodyMode "json"; lists are flat string items). Two layers:
//  1. parseNavModel(rows)      - what the owner stored, validated: invalid / hostile / over-cap / duplicate items are dropped (never thrown on), labels are
//                                sanitised plain text, links are typed (`page:<key>`, `product:<id>`, `category:<id>`, `/path`, `https://...`, `custom:<id>`).
//  2. resolveHeaderNav / resolveFooter - the model + the live context (hidden pages, plan gates, published custom pages) -> exactly what to render.
// FORCED items are never stored and can never be removed: the header always links /products; the footer always renders "All Products", the Shipping & returns /
// Privacy / Terms links, the dealer licence + registration lines and the platform privacy/terms links (those parts of the components are not model-driven).
// With NO stored model the resolvers return the built-in destinations and copy, so the storefront HTML is byte-identical to the pre-10.4 chrome.
import { isSafeLink } from "./links";
import { parseLinkValue } from "./link-refs";
import type { FieldSpec, ListSpec, SectionSpec } from "./shared";

export const NAV_LABEL_MAX = 30;
export const HEADER_NAV_MAX = 8;
export const FOOTER_COLUMNS_MAX = 4;
export const FOOTER_COLUMN_LINKS_MAX = 8;
export const FOOTER_LINKS_MAX = FOOTER_COLUMNS_MAX * FOOTER_COLUMN_LINKS_MAX;
export const SOCIAL_MAX = 6;
export const COLUMN_NAME_MAX = 24;
export const SOCIAL_LABEL_MAX = 24;
export const LINK_FIELD_MAX = 200;
export const CTA_LABEL_MAX = 24;
export const TAGLINE_MAX = 200;
export const ABOUT_TEXT_MAX = 300;
export const ADDRESS_MAX = 200;
export const COPYRIGHT_MAX = 120;
/** At most this many auto-appended custom pages (showInNav) join the header on top of the owner's items. */
export const CUSTOM_NAV_EXTRA_MAX = 6;

/** The built-in copy the footer shows when the owner wrote none (byte-identical to the pre-10.4 footer). */
export const DEFAULT_FOOTER_TAGLINE = "Crop protection and farm inputs, with product guidance and a dose calculator for growers.";
export const DEFAULT_COPYRIGHT_TEXT = "All rights reserved.";

/** Hosts a social link may point to (exact host or any subdomain). Everything else is refused. */
export const SOCIAL_HOSTS = ["facebook.com", "fb.com", "instagram.com", "x.com", "twitter.com", "youtube.com", "youtu.be", "linkedin.com", "tiktok.com", "whatsapp.com", "wa.me", "t.me", "telegram.me", "pinterest.com"] as const;

/** The built-in header destinations, in display order (the same entries constants/NAV_LINKS held). `pageKey` ties an entry to a hideable page. */
export const DEFAULT_NAV_ITEMS: readonly { label: string; link: string; pageKey?: string }[] = [
  { label: "Home", link: "page:home" },
  { label: "Products", link: "page:products" },
  { label: "Nearby Help", link: "page:nearby-help", pageKey: "nearby-help" },
  { label: "Farm Results", link: "page:case-studies", pageKey: "case-studies" },
  { label: "Precision Dose", link: "page:precision-dose", pageKey: "precision-dose" },
  { label: "About", link: "page:about", pageKey: "about" },
];

// ---------------------------------------------------------------------------------------------
// Specs (kept OUT of the block registry on purpose: header / footer are not addable blocks; shared.ts exposes them through SECTION_INVENTORY["global"]).

const navLinkField: FieldSpec = { key: "link", label: "Link", kind: "text", max: LINK_FIELD_MAX, validate: "navlink" };

/** Extra (cross-field) save validation. Lenient on purpose: an item that is not complete yet is simply not rendered; only hostile values and caps are errors. */
function validateHeaderBody(body: { fields: Record<string, string>; lists: Record<string, Record<string, string>[]> }): Record<string, string> {
  const errors: Record<string, string> = {};
  const cta = body.fields.ctaLabel?.trim() ?? "";
  const ctaLink = body.fields.ctaLink?.trim() ?? "";
  if (cta && !ctaLink) errors["fields.ctaLink"] = "Pick where the button goes.";
  return errors;
}

function validateFooterBody(body: { fields: Record<string, string>; lists: Record<string, Record<string, string>[]> }): Record<string, string> {
  const errors: Record<string, string> = {};
  const links = body.lists.links ?? [];
  const perColumn = new Map<string, number>();
  links.forEach((it, i) => {
    const col = (it.column ?? "").trim().toLowerCase();
    if (!col) return;
    if (!perColumn.has(col) && perColumn.size >= FOOTER_COLUMNS_MAX) errors[`lists.links.${i}.column`] = `At most ${FOOTER_COLUMNS_MAX} columns.`;
    const n = (perColumn.get(col) ?? 0) + 1;
    if (n > FOOTER_COLUMN_LINKS_MAX && !errors[`lists.links.${i}.column`]) errors[`lists.links.${i}.column`] = `At most ${FOOTER_COLUMN_LINKS_MAX} links per column.`;
    perColumn.set(col, n);
  });
  return errors;
}

export const HEADER_SPEC: SectionSpec = {
  key: "header",
  label: "Header",
  description: "The menu at the top of every page. The logo, search, cart and account stay as they are; the Products link can never be removed.",
  live: true,
  bodyMode: "json",
  hasImage: false,
  headlineOptional: true,
  bodyFields: [
    { key: "ctaLabel", label: "Button label", kind: "text", max: CTA_LABEL_MAX, hint: "An optional extra button next to the menu. Leave empty for none." },
    { key: "ctaLink", label: "Button link", kind: "text", max: LINK_FIELD_MAX, validate: "navlink" },
  ],
  lists: [
    { key: "navItems", label: "Menu items", itemLabel: "Menu item", max: HEADER_NAV_MAX, fields: [{ key: "label", label: "Label", kind: "text", max: NAV_LABEL_MAX }, navLinkField] },
  ],
  validateBody: validateHeaderBody,
};

export const FOOTER_SPEC: SectionSpec = {
  key: "footer",
  label: "Footer",
  description: "The footer of every page. The shipping, privacy and terms links, the licence line and the platform links stay in place.",
  live: true,
  bodyMode: "json",
  hasImage: false,
  headlineOptional: true,
  bodyFields: [
    { key: "tagline", label: "Tagline", kind: "textarea", max: TAGLINE_MAX },
    { key: "aboutText", label: "About text", kind: "textarea", max: ABOUT_TEXT_MAX },
    { key: "contactAddress", label: "Address", kind: "textarea", max: ADDRESS_MAX, hint: "Shown with your support contact details." },
    { key: "copyrightText", label: "Copyright text", kind: "text", max: COPYRIGHT_MAX },
  ],
  lists: [
    {
      key: "links",
      label: "Link columns",
      itemLabel: "Link",
      max: FOOTER_LINKS_MAX,
      fields: [{ key: "column", label: "Column name", kind: "text", max: COLUMN_NAME_MAX }, { key: "label", label: "Label", kind: "text", max: NAV_LABEL_MAX }, navLinkField],
    },
    { key: "social", label: "Social links", itemLabel: "Social link", max: SOCIAL_MAX, fields: [{ key: "label", label: "Name", kind: "text", max: SOCIAL_LABEL_MAX }, { key: "url", label: "Address", kind: "text", max: LINK_FIELD_MAX, validate: "social" }] },
  ] satisfies ListSpec[],
  validateBody: validateFooterBody,
};

export const GLOBAL_SECTION_SPECS: SectionSpec[] = [HEADER_SPEC, FOOTER_SPEC];

// ---------------------------------------------------------------------------------------------
// Link validation

const BLOCKED_PATH_PREFIXES = ["/api", "/dashboard", "/super-admin", "/_next"] as const;
const CUSTOM_REF_RE = /^custom:([a-z0-9]{8,32})$/;

export type NavTarget =
  | { kind: "page"; href: string; ref: string; external: false }
  | { kind: "product" | "category"; href: string; ref: string; external: false }
  | { kind: "path"; href: string; ref: string; external: false }
  | { kind: "https"; href: string; ref: string; external: true }
  | { kind: "custom"; href: null; ref: string; external: false };

/** A stored nav link -> its target, or null (hostile, malformed or a kind a menu does not allow: phone / WhatsApp / email). */
export function parseNavLink(raw: unknown): NavTarget | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v || v.length > LINK_FIELD_MAX) return null;
  const c = CUSTOM_REF_RE.exec(v);
  if (c) return { kind: "custom", href: null, ref: c[1], external: false };
  const p = parseLinkValue(v);
  if (!p) return null;
  switch (p.kind) {
    case "page": return { kind: "page", href: p.href, ref: p.ref, external: false };
    case "product": return { kind: "product", href: p.href, ref: p.ref, external: false };
    case "category": return { kind: "category", href: p.href, ref: p.ref, external: false };
    case "web": {
      if (!isSafeLink(p.href)) return null;
      if (p.href.startsWith("/")) {
        const path = p.href.split(/[?#]/)[0].toLowerCase();
        if (BLOCKED_PATH_PREFIXES.some((b) => path === b || path.startsWith(`${b}/`))) return null;
        return { kind: "path", href: p.href, ref: p.href, external: false };
      }
      return { kind: "https", href: p.href, ref: p.href, external: true };
    }
    default: return null; // tel / WhatsApp / email: not a menu destination
  }
}
export const isValidNavLink = (v: unknown): boolean => parseNavLink(v) !== null;

/** Social address: https only, no credentials, host on the allow-list (exact or subdomain). */
export function parseSocialUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v || v.length > LINK_FIELD_MAX || !isSafeLink(v) || !v.startsWith("https://")) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    const host = u.hostname.toLowerCase();
    return SOCIAL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? v : null;
  } catch {
    return null;
  }
}
export const isValidSocialUrl = (v: unknown): boolean => parseSocialUrl(v) !== null;

// ---------------------------------------------------------------------------------------------
// parseNavModel

/** Plain text for a label: control / bidi-override / zero-width characters removed, whitespace collapsed, capped. Rendering still escapes it (React). */
export function cleanLabel(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export type ModelNavItem = { /** the item's index in the STORED list (what edit mode patches) */ index: number; label: string; target: NavTarget };
export type ModelFooterColumn = { name: string; links: ModelNavItem[] };
export type NavModel = {
  header: { items: ModelNavItem[]; cta: { label: string; target: NavTarget } | null; /** a stored (non-empty) menu list exists */ stored: boolean };
  footer: {
    tagline: string | null;
    aboutText: string | null;
    contactAddress: string | null;
    copyrightText: string | null;
    columns: ModelFooterColumn[];
    social: { index: number; label: string; href: string }[];
  };
};

export type GlobalRowsInput = { header?: { body: string | null } | null; footer?: { body: string | null } | null };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function bodyOf(row: { body: string | null } | null | undefined): Record<string, unknown> {
  if (!row?.body) return {};
  try {
    const j: unknown = JSON.parse(row.body);
    return isObj(j) ? j : {};
  } catch {
    return {};
  }
}
const list = (b: Record<string, unknown>, key: string, max: number): Record<string, unknown>[] =>
  (Array.isArray(b[key]) ? (b[key] as unknown[]) : []).slice(0, max).map((x) => (isObj(x) ? x : {}));
const text = (v: unknown, max: number): string | null => {
  const s = cleanLabel(v, max);
  return s ? s : null;
};
const targetKey = (t: NavTarget): string => (t.kind === "custom" ? `custom:${t.ref}` : t.href ?? "");

/** Validates what the owner stored. Never throws; every invalid piece is dropped, duplicates (same destination) keep the first, caps apply. */
export function parseNavModel(rows: GlobalRowsInput | null | undefined): NavModel {
  const h = bodyOf(rows?.header);
  const f = bodyOf(rows?.footer);

  const seen = new Set<string>();
  const items: ModelNavItem[] = [];
  list(h, "navItems", HEADER_NAV_MAX).forEach((it, index) => {
    const label = cleanLabel(it.label, NAV_LABEL_MAX);
    const target = parseNavLink(it.link);
    if (!label || !target) return;
    const k = targetKey(target);
    if (seen.has(k)) return;
    seen.add(k);
    items.push({ index, label, target });
  });
  const ctaLabel = cleanLabel(h.ctaLabel, CTA_LABEL_MAX);
  const ctaTarget = parseNavLink(h.ctaLink);
  const cta = ctaLabel && ctaTarget ? { label: ctaLabel, target: ctaTarget } : null;

  const colMap = new Map<string, ModelFooterColumn>();
  const colSeen = new Set<string>();
  list(f, "links", FOOTER_LINKS_MAX).forEach((it, index) => {
    const name = cleanLabel(it.column, COLUMN_NAME_MAX);
    const label = cleanLabel(it.label, NAV_LABEL_MAX);
    const target = parseNavLink(it.link);
    if (!name || !label || !target) return;
    const ck = name.toLowerCase();
    let col = colMap.get(ck);
    if (!col) {
      if (colMap.size >= FOOTER_COLUMNS_MAX) return;
      col = { name, links: [] };
      colMap.set(ck, col);
    }
    const k = `${ck}|${targetKey(target)}`;
    if (colSeen.has(k) || col.links.length >= FOOTER_COLUMN_LINKS_MAX) return;
    colSeen.add(k);
    col.links.push({ index, label, target });
  });
  const social: NavModel["footer"]["social"] = [];
  const socialSeen = new Set<string>();
  list(f, "social", SOCIAL_MAX).forEach((it, index) => {
    const label = cleanLabel(it.label, SOCIAL_LABEL_MAX);
    const href = parseSocialUrl(it.url);
    if (!label || !href || socialSeen.has(href)) return;
    socialSeen.add(href);
    social.push({ index, label, href });
  });

  return {
    header: { items, cta, stored: items.length > 0 },
    footer: {
      tagline: text(f.tagline, TAGLINE_MAX),
      aboutText: text(f.aboutText, ABOUT_TEXT_MAX),
      contactAddress: text(f.contactAddress, ADDRESS_MAX),
      copyrightText: text(f.copyrightText, COPYRIGHT_MAX),
      columns: [...colMap.values()].filter((c) => c.links.length > 0),
      social,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Resolution against the live context

export type CustomNavEntry = { id: string; label: string; href: string };
export type NavContext = {
  /** pageKeys the tenant disabled / that are not available (About unpublished, Nearby Help on Startup, ...): their links are omitted. */
  hiddenPageKeys: readonly string[];
  /** Crop diagnosis is live (Business plan + enabled). */
  diagnoseLive: boolean;
  /** Published custom pages flagged showInNav (getCustomNavItems), already capped. */
  customNav: readonly CustomNavEntry[];
};
export type ResolvedLink = {
  name: string;
  href: string;
  external: boolean;
  /** Index in the stored list (edit mode attaches the field attributes by it); null = built in / auto-added, not editable. */
  editIndex: number | null;
};

/** The hideable page key a destination belongs to (so a stale model never links to a hidden page). */
export function pageKeyOfHref(href: string): string | null {
  const path = href.split(/[?#]/)[0];
  if (path === "/nearby-help" || path.startsWith("/nearby-help/") || path.startsWith("/field-officers")) return "nearby-help";
  if (path === "/case-studies" || path.startsWith("/case-studies/")) return "case-studies";
  if (path === "/precision-dose") return "precision-dose";
  if (path === "/about" || path === "/our-story") return "about";
  if (path === "/diagnose") return "diagnose";
  if (path === "/chatbot") return "chatbot";
  return null;
}
function hiddenHref(href: string, ctx: NavContext): boolean {
  const k = pageKeyOfHref(href);
  if (!k) return false;
  if (k === "diagnose") return !ctx.diagnoseLive;
  return ctx.hiddenPageKeys.includes(k);
}

function resolveTarget(target: NavTarget, customNav: readonly CustomNavEntry[]): { href: string; external: boolean; fallbackLabel?: string } | null {
  if (target.kind === "custom") {
    const c = customNav.find((x) => x.id === target.ref);
    return c ? { href: c.href, external: false, fallbackLabel: c.label } : null;
  }
  return { href: target.href, external: target.external };
}

/**
 * The header menu to render. No stored items: the built-in destinations (hidden pages removed) + the Diagnose entry + custom pages, exactly as before. Stored items:
 * the owner's order, with hidden / unavailable destinations dropped, the FORCED Products link re-inserted when missing, Diagnose appended while live and custom pages
 * (showInNav) the owner did not place appended at the end. `editIndex` is the position in the stored list (the DEFAULT_NAV_ITEMS position while nothing is stored).
 */
export function resolveHeaderNav(model: NavModel["header"], ctx: NavContext): ResolvedLink[] {
  const out: ResolvedLink[] = [];
  if (!model.stored) {
    DEFAULT_NAV_ITEMS.forEach((d, i) => {
      if (d.pageKey && ctx.hiddenPageKeys.includes(d.pageKey)) return;
      const t = parseNavLink(d.link)!;
      out.push({ name: d.label, href: t.href as string, external: false, editIndex: i });
    });
  } else {
    for (const it of model.items) {
      const r = resolveTarget(it.target, ctx.customNav);
      if (!r || hiddenHref(r.href, ctx)) continue;
      out.push({ name: it.label, href: r.href, external: r.external, editIndex: it.index });
    }
    if (!out.some((l) => l.href === "/products")) {
      const homeFirst = out.length > 0 && out[0].href === "/";
      out.splice(homeFirst ? 1 : 0, 0, { name: "Products", href: "/products", external: false, editIndex: null });
    }
  }
  if (ctx.diagnoseLive && !out.some((l) => l.href === "/diagnose")) out.push({ name: "Diagnose", href: "/diagnose", external: false, editIndex: null });
  let extra = 0;
  for (const c of ctx.customNav) {
    if (out.some((l) => l.href === c.href)) continue;
    if (++extra > CUSTOM_NAV_EXTRA_MAX) break;
    out.push({ name: c.label, href: c.href, external: false, editIndex: null });
  }
  return out;
}

export function resolveHeaderCta(model: NavModel["header"], ctx: NavContext): { name: string; href: string; external: boolean } | null {
  if (!model.cta) return null;
  const r = resolveTarget(model.cta.target, ctx.customNav);
  if (!r || hiddenHref(r.href, ctx)) return null;
  return { name: model.cta.label, href: r.href, external: r.external };
}

export type ResolvedFooterColumn = { name: string; links: ResolvedLink[] };
export type ResolvedFooter = {
  tagline: string;
  aboutText: string | null;
  contactAddress: string | null;
  copyrightText: string;
  columns: ResolvedFooterColumn[];
  social: { name: string; href: string; editIndex: number }[];
  /** true when ANY owner copy / link exists (the renderers use it only for tests; with nothing stored every field is the built-in value). */
  customised: boolean;
};

export function resolveFooter(model: NavModel["footer"], ctx: NavContext): ResolvedFooter {
  const columns: ResolvedFooterColumn[] = [];
  for (const c of model.columns) {
    const links: ResolvedLink[] = [];
    for (const l of c.links) {
      const r = resolveTarget(l.target, ctx.customNav);
      if (!r || hiddenHref(r.href, ctx)) continue;
      links.push({ name: l.label, href: r.href, external: r.external, editIndex: l.index });
    }
    if (links.length) columns.push({ name: c.name, links });
  }
  return {
    tagline: model.tagline ?? DEFAULT_FOOTER_TAGLINE,
    aboutText: model.aboutText,
    contactAddress: model.contactAddress,
    copyrightText: model.copyrightText ?? DEFAULT_COPYRIGHT_TEXT,
    columns,
    social: model.social.map((s) => ({ name: s.label, href: s.href, editIndex: s.index })),
    customised: !!(model.tagline || model.aboutText || model.contactAddress || model.copyrightText || columns.length || model.social.length),
  };
}

// ---------------------------------------------------------------------------------------------
// Editor defaults (what the Header & footer form starts from while nothing is stored)

export function globalEditorDefaults(): Record<"header" | "footer", { headline: string | null; subheadline: string | null; body: string; imageUrl: null; imageAlt: null }> {
  return {
    header: { headline: null, subheadline: null, body: JSON.stringify({ ctaLabel: "", ctaLink: "", navItems: DEFAULT_NAV_ITEMS.map((d) => ({ label: d.label, link: d.link })) }), imageUrl: null, imageAlt: null },
    footer: { headline: null, subheadline: null, body: JSON.stringify({ tagline: DEFAULT_FOOTER_TAGLINE, aboutText: "", contactAddress: "", copyrightText: DEFAULT_COPYRIGHT_TEXT, links: [], social: [] }), imageUrl: null, imageAlt: null },
  };
}
