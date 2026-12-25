// Module 17 / 17.13: pure (client-safe) definitions for custom pages: id / key / slug rules, the reserved-slug list, plan-limit fallback, starter templates.
// No server imports. The server side lives in lib/cms/custom-pages.ts.

export const CUSTOM_PAGE_ID_RE = /^[a-z0-9]{8,32}$/;
export const CUSTOM_PAGE_KEY_RE = /^custom:[a-z0-9]{8,32}$/;
export const CUSTOM_KEY_PREFIX = "custom:";
export const SLUG_MIN = 3;
export const SLUG_MAX = 60;
export const TITLE_MAX = 120;
export const NAV_LABEL_MAX = 40;
export const NAV_ITEMS_MAX = 6; // the navbar must stay usable: at most this many custom items reach the chrome
export const REDIRECT_TTL_DAYS = 90;
export const MAX_REDIRECTS_PER_PAGE = 20;
export const CUSTOM_PAGES_LIMIT_KEY = "custom-pages";
/** Static fallback when the FeatureFlag row is missing / disabled (same numbers the M3 migration seeds). */
export const STATIC_CUSTOM_PAGES_CAP: Record<"startup" | "standard" | "business", number | null> = { startup: 3, standard: 10, business: 30 };

export const isCustomPageKey = (v: unknown): v is `custom:${string}` => typeof v === "string" && CUSTOM_PAGE_KEY_RE.test(v);
export const customPageKey = (id: string): `custom:${string}` => `${CUSTOM_KEY_PREFIX}${id}`;
export const customPageIdOf = (pageKey: string): string | null => (CUSTOM_PAGE_KEY_RE.test(pageKey) ? pageKey.slice(CUSTOM_KEY_PREFIX.length) : null);
export const customPagePath = (slug: string): string => `/p/${slug}`;

/**
 * Words a slug may never be: every top-level storefront route directory (kept in sync by tests/module17-editor/fr-m17-custom-pages.test.mts, which enumerates the real
 * app/(storefront) tree) plus the platform paths in 17.13 "Audit corrections". Compared case-insensitively against the whole slug.
 */
export const STOREFRONT_ROUTE_WORDS = [
  "bundles", "cart", "case-studies", "chatbot", "checkout", "diagnose", "field-officers", "forgot-password", "login", "nearby-help", "newsletter",
  "our-story", "policies", "precision-dose", "products", "profile", "reset-password", "returns", "signup", "verify-email",
] as const;
export const PLATFORM_RESERVED_WORDS = [
  "api", "dashboard", "super-admin", "p", "_next", "about", "our-story", "sitemap", "sitemap.xml", "robots", "robots.txt", "manifest", "manifest.webmanifest",
  "icon", "favicon", "favicon.ico", "home", "index", "admin", "static", "public", "not-found", "404", "500", "new", "edit", "preview", "checkout-success",
] as const;
export const RESERVED_SLUGS: ReadonlySet<string> = new Set<string>([...STOREFRONT_ROUTE_WORDS, ...PLATFORM_RESERVED_WORDS]);

const SLUG_SHAPE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export type SlugCheck = { ok: true; slug: string } | { ok: false; code: "slug_invalid" | "slug_reserved"; message: string };

/** Pure slug validation. Never normalises (uppercase, unicode, spaces, traversal, double / edge hyphens are refused, not silently fixed). */
export function checkSlug(raw: unknown): SlugCheck {
  if (typeof raw !== "string") return { ok: false, code: "slug_invalid", message: "Enter a web address for the page." };
  if (raw.length < SLUG_MIN || raw.length > SLUG_MAX) return { ok: false, code: "slug_invalid", message: `The web address must be ${SLUG_MIN} to ${SLUG_MAX} characters.` };
  if (!SLUG_SHAPE.test(raw)) return { ok: false, code: "slug_invalid", message: "Use only lowercase letters, digits and single hyphens (no spaces, no hyphen at the start or end)." };
  if (RESERVED_SLUGS.has(raw)) return { ok: false, code: "slug_reserved", message: `"${raw}" is used by the store itself. Choose another web address.` };
  return { ok: true, slug: raw };
}

/** Title -> suggested slug (editor helper and the duplicate flow). Always returns a shape-valid candidate, or "" when nothing usable remains. */
export function suggestSlug(title: string): string {
  const s = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, SLUG_MAX).replace(/-+$/g, "");
  return s;
}

export function checkTitle(raw: unknown): { ok: true; title: string } | { ok: false; message: string } {
  if (typeof raw !== "string") return { ok: false, message: "Enter a page title." };
  const t = raw.replace(/\s+/g, " ").trim();
  if (!t.length || t.length > TITLE_MAX || /[\u0000-\u001f\u007f<>]/.test(t)) return { ok: false, message: `The title must be 1 to ${TITLE_MAX} characters and cannot contain < or >.` };
  return { ok: true, title: t };
}

// ---- starter templates (17.13 "Use template") ----------------------------------------------------------------------------------------------
export const CUSTOM_TEMPLATES = ["blank", "about", "delivery", "faq", "contact", "offer"] as const;
export type CustomTemplate = (typeof CUSTOM_TEMPLATES)[number];
export const isCustomTemplate = (v: unknown): v is CustomTemplate => typeof v === "string" && (CUSTOM_TEMPLATES as readonly string[]).includes(v);

export type StarterBlock = { type: "rich-text" | "image-text" | "banner" | "faq" | "contact-info"; values: Record<string, unknown> };
/** Plain starter copy (owner edits it). `buttonHref` values are internal paths that pass the shared link validator. */
export const TEMPLATE_BLOCKS: Record<CustomTemplate, readonly StarterBlock[]> = {
  blank: [{ type: "rich-text", values: { headline: "New page", bodyText: "Write something here." } }],
  about: [
    { type: "banner", values: { headline: "About us", subheadline: "Who we are and why farmers trust us.", variant: "centered" } },
    { type: "rich-text", values: { headline: "Our story", bodyText: "Tell your customers how the store started, what you stand for and who is behind it." } },
    { type: "image-text", values: { headline: "What we do", fields: { text: "Describe your products and the advice you give growers." }, variant: "image-right" } },
  ],
  delivery: [
    { type: "rich-text", values: { headline: "Delivery information", bodyText: "Tell customers where you deliver, how long it takes and what it costs.\n\n- Delivery areas: add your cities\n- Delivery time: add the usual number of days\n- Charges: add your delivery fees" } },
    { type: "rich-text", values: { headline: "Returns", bodyText: "Explain how customers can return an item and who to contact." } },
  ],
  faq: [
    { type: "rich-text", values: { headline: "Frequently asked questions", bodyText: "Quick answers to the questions we hear most." } },
    { type: "faq", values: { headline: "Questions", lists: { items: [{ question: "How do I place an order?", answer: "Add products to your cart and check out." }, { question: "How long does delivery take?", answer: "Add your usual delivery time here." }] } } },
  ],
  contact: [
    { type: "rich-text", values: { headline: "Contact us", bodyText: "We are happy to help with your questions." } },
    { type: "contact-info", values: { headline: "Find us", fields: { address: "", phone: "", email: "", hours: "" } } },
  ],
  offer: [
    { type: "banner", values: { headline: "Our current offer", subheadline: "Describe the offer in one line.", fields: { buttonLabel: "Shop now", buttonHref: "/products" }, variant: "centered" } },
    { type: "rich-text", values: { headline: "Details", bodyText: "Explain what is included, who it is for and when it ends." } },
  ],
};
