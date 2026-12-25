// Module 17.1 - the block registry. ONE source of truth for every block type. The core entries below are the
// section inventory migrated verbatim from lib/cms/shared.ts (specs are the very same objects as before);
// `SECTION_INVENTORY` and `getSectionSpec` are thin derivations re-exported by shared.ts so existing imports
// keep working with identical behaviour. Pure and client-safe: no server imports (type-only import from shared).

import type { FieldSpec, ListSpec, PageKey, SectionSpec } from "../shared";
import { GLOBAL_SECTION_SPECS } from "../nav-model";

const eyebrow: FieldSpec = { key: "eyebrow", label: "Eyebrow", kind: "text", max: 80 };
const highlight = (hint = "Must appear inside the headline; shown in the accent color."): FieldSpec => ({
  key: "highlight",
  label: "Highlighted words",
  kind: "text",
  max: 120,
  hint,
});

const HOME_SECTIONS: SectionSpec[] = [
  {
    key: "hero",
    label: "Hero",
    description: "The first screen: headline, intro, image and call-to-action buttons.",
    live: true,
    bodyMode: "json",
    hasImage: true,
    bodyFields: [
      eyebrow,
      highlight(),
      { key: "primaryCtaLabel", label: "Primary button label", kind: "text", max: 40 },
      { key: "secondaryCtaLabel", label: "Secondary button label", kind: "text", max: 40 },
      { key: "badgeTitle", label: "Badge title", kind: "text", max: 60 },
      { key: "badgeSubtitle", label: "Badge subtitle", kind: "text", max: 60 },
    ],
    lists: [
      {
        key: "stats",
        label: "Stat bubbles",
        itemLabel: "Stat",
        max: 2,
        fields: [
          { key: "value", label: "Value", kind: "text", max: 30 },
          { key: "label", label: "Label", kind: "text", max: 60 },
        ],
      },
    ],
  },
  {
    key: "why-choose",
    label: "Why choose us",
    description: "The icon cards explaining why farmers should buy from this store.",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [eyebrow, highlight()],
    lists: [
      {
        key: "items",
        label: "Cards",
        itemLabel: "Card",
        max: 5,
        fields: [
          { key: "icon", label: "Icon", kind: "icon" },
          { key: "title", label: "Title", kind: "text", max: 80 },
          { key: "description", label: "Description", kind: "textarea", max: 300 },
        ],
      },
    ],
  },
  {
    key: "crop-solutions",
    label: "Crop solutions",
    description: "Quick links by crop problem (insects, weeds, fungal disease...).",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [highlight()],
    lists: [
      {
        key: "items",
        label: "Solution tiles",
        itemLabel: "Tile",
        max: 6,
        fields: [
          { key: "icon", label: "Icon", kind: "icon" },
          { key: "label", label: "Label", kind: "text", max: 60 },
        ],
      },
    ],
  },
  {
    key: "testimonials",
    label: "Testimonials",
    description: "Farmer stories and results.",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [eyebrow, highlight()],
    lists: [
      {
        key: "items",
        label: "Stories",
        itemLabel: "Story",
        max: 10,
        fields: [
          { key: "name", label: "Farmer name", kind: "text", max: 80 },
          { key: "role", label: "Role", kind: "text", max: 80 },
          { key: "location", label: "Location", kind: "text", max: 80 },
          { key: "problem", label: "Problem", kind: "textarea", max: 400 },
          { key: "solution", label: "Solution", kind: "textarea", max: 400 },
          { key: "quote", label: "Quote", kind: "textarea", max: 400 },
          { key: "resultValue", label: "Result value", kind: "text", max: 30 },
          { key: "resultLabel", label: "Result label", kind: "text", max: 60 },
          { key: "product", label: "Product", kind: "text", max: 80 },
          { key: "tag", label: "Tag", kind: "text", max: 40 },
        ],
      },
    ],
  },
  {
    key: "chat-faq",
    label: "Chat FAQ",
    description: "The interactive FAQ chat window.",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [
      eyebrow,
      highlight(),
      { key: "assistantName", label: "Assistant name", kind: "text", max: 60 },
      { key: "welcomeMessage", label: "Welcome message", kind: "textarea", max: 300 },
    ],
    lists: [
      {
        key: "items",
        label: "Questions",
        itemLabel: "Question",
        max: 12,
        fields: [
          { key: "question", label: "Question", kind: "text", max: 160 },
          { key: "answer", label: "Answer", kind: "textarea", max: 600 },
        ],
      },
    ],
  },
  {
    key: "newsletter",
    label: "Newsletter",
    description: "The email sign-up band.",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [
      eyebrow,
      highlight(),
      { key: "trustLine", label: "Trust line", kind: "text", max: 120 },
      { key: "placeholder", label: "Input placeholder", kind: "text", max: 60 },
      { key: "buttonLabel", label: "Button label", kind: "text", max: 40 },
      { key: "finePrint", label: "Fine print", kind: "text", max: 200 },
    ],
    lists: [],
  },
  {
    key: "contact",
    label: "Contact",
    description: "The contact form block and your contact details.",
    live: true,
    bodyMode: "json",
    hasImage: false,
    bodyFields: [eyebrow, highlight(), { key: "formTitle", label: "Form title", kind: "text", max: 80 }],
    lists: [
      {
        key: "details",
        label: "Contact details",
        itemLabel: "Detail",
        max: 6,
        fields: [
          { key: "icon", label: "Icon", kind: "icon" },
          { key: "title", label: "Title", kind: "text", max: 60 },
          { key: "value", label: "Value", kind: "text", max: 200 },
        ],
      },
    ],
  },
];

// SF3 (decision, SRS addendum 3.10.2b): the tenant-editable About page. Story / Mission are Markdown-lite text (safe renderer, no HTML);
// Values, Team (photos limited to the tenant's own uploads) and Trust badges are structured lists; the closing CTA is a headline + button label.
const ABOUT_SECTIONS: SectionSpec[] = [
  { key: "story", label: "Our story", description: "The page title, a short intro, your story and a photo. Publishing this section is what makes the About page appear.", live: true, bodyMode: "text", hasImage: true, headlineLabel: "Page title", subheadlineLabel: "Intro", bodyFields: [], lists: [] },
  { key: "mission", label: "Mission", description: "What the company stands for, in a few sentences.", live: true, bodyMode: "text", hasImage: false, headlineLabel: "Heading", subheadlineLabel: "Short line under the heading", bodyFields: [], lists: [] },
  {
    key: "values", label: "Values", description: "Up to 6 icon cards: what farmers can expect from you.", live: true, bodyMode: "json", hasImage: false, headlineLabel: "Heading", subheadlineLabel: "Intro", bodyFields: [],
    lists: [{ key: "items", label: "Value cards", itemLabel: "Card", max: 6, fields: [{ key: "icon", label: "Icon", kind: "icon" }, { key: "title", label: "Title", kind: "text", max: 80 }, { key: "description", label: "Description", kind: "textarea", max: 300 }] }],
  },
  {
    key: "team", label: "Team", description: "Up to 8 people with an optional photo (uploaded here, stored in your own folder).", live: true, bodyMode: "json", hasImage: false, headlineLabel: "Heading", subheadlineLabel: "Intro", bodyFields: [],
    lists: [{ key: "members", label: "Team members", itemLabel: "Member", max: 8, fields: [{ key: "photo", label: "Photo", kind: "image" }, { key: "name", label: "Name", kind: "text", max: 80 }, { key: "role", label: "Role", kind: "text", max: 80 }, { key: "bio", label: "Short bio", kind: "textarea", max: 300 }] }],
  },
  {
    key: "trust", label: "Certifications and trust", description: "Up to 6 badges, e.g. licences, certifications, years in business. Only add what is true and verifiable.", live: true, bodyMode: "json", hasImage: false, headlineLabel: "Heading", subheadlineLabel: "Intro", bodyFields: [],
    lists: [{ key: "badges", label: "Badges", itemLabel: "Badge", max: 6, fields: [{ key: "icon", label: "Icon", kind: "icon" }, { key: "title", label: "Title", kind: "text", max: 80 }, { key: "description", label: "Detail", kind: "textarea", max: 200 }] }],
  },
  {
    key: "cta", label: "Closing call to action", description: "The band at the bottom of the page.", live: true, bodyMode: "json", hasImage: false, headlineLabel: "Heading", subheadlineLabel: "Line under the heading",
    bodyFields: [{ key: "buttonLabel", label: "Button label", kind: "text", max: 40, hint: "The button opens the store's Contact section." }], lists: [],
  },
];

function textSlot(key: string, label: string, description: string, withImage = false): SectionSpec {
  return { key, label, description, live: false, bodyMode: "text", hasImage: withImage, bodyFields: [], lists: [] };
}

// Forward-provisioned inventories (SRS-stated page sections). Live-data blocks (product grids, the
// cart line items, the order list, maps) are NEVER listed: they are not SectionContent-backed.

// ---------------------------------------------------------------------------------------------
// Registry shape

export type BlockCategory = "hero" | "content" | "catalog" | "social-proof" | "conversion" | "layout" | "page-header" | "other";
export type StyleOption = "spacing" | "background" | "alignment" | "width" | "textSize" | "buttonStyle";

export type BlockDefinition = {
  /** Registered block type. For core sections this equals the sectionKey (code reads `blockType ?? sectionKey`). */
  type: string;
  label: string;
  /** lucide icon name (library thumbnails, outline). */
  icon: string;
  category: BlockCategory;
  /** Field spec of the block on its FIRST allowed page (reuses SectionSpec.bodyFields / lists). */
  fields: { bodyFields: FieldSpec[]; lists: ListSpec[] };
  /** Named layout variants (e.g. hero split / centered). Empty until later sub-modules add them. */
  variants: readonly string[];
  /** Which brand-token style controls apply (17.7). Empty until 17.7. */
  styleOptions: readonly StyleOption[];
  allowedPages: readonly PageKey[];
  /** Minimum plan tier needed to add the block (none for core). */
  minPlan?: string;
  /** Core sections can be hidden, never deleted. */
  removable: boolean;
  maxPerPage: number;
  /** Locked regions (live data / functional core) can be styled but never removed or reordered. No core section is locked today. */
  locked: boolean;
  /** True exactly when the block is one of the built-in core sections. */
  core: boolean;
  /** Per-page section spec for core blocks (a type such as `page-header` exists on several pages with different copy). */
  coreSpecs: Partial<Record<PageKey, SectionSpec>>;
  /** Storefront component id; wired by 17.3/17.12 (the registry stays free of component imports). */
  render?: string;
  /** Non-core blocks: how the body is stored (default "text") and whether the block has an image. */
  bodyMode?: "json" | "text";
  hasImage?: boolean;
  /** B3 (gap 8): sample content applied when the block is added / duplicated / pasted so the FIRST autosave is valid (headline is required for json blocks).
   *  Flat editor-document field names: headline, subheadline, body, body field keys, `list:<list>:<n>:<field>`. Must pass parseSectionInput. */
  defaults?: Readonly<Record<string, string>>;
};

// ---------------------------------------------------------------------------------------------
// Core sections: per-page order is the order of the previous SECTION_INVENTORY.

const CORE_PAGE_SPECS: Record<PageKey, SectionSpec[]> = {
  home: HOME_SECTIONS,
  products: [textSlot("page-header", "Page header", "Title and intro above the catalog.")],
  "case-studies": [
    textSlot("page-header", "Page header", "Title and intro above the case-study list."),
    textSlot("cta-banner", "Closing banner", "The call-to-action band under the list."),
  ],
  "nearby-help": [textSlot("page-header", "Page header", "Title and intro above the officer finder.")],
  "precision-dose": [textSlot("page-header", "Page header", "Title and intro above the calculator.")],
  cart: [
    textSlot("page-header", "Page header", "Title above the cart."),
    textSlot("empty-state", "Empty cart message", "Shown when the cart has no items."),
  ],
  profile: [textSlot("page-header", "Page header", "Title above the account page.")],
  about: ABOUT_SECTIONS,
  // 17.10 step 10.1: keys added to PAGE_KEYS. Only pages whose copy is wired carry a section; the rest get theirs in 10.3c-e (empty = slots/locked regions only).
  bundles: [textSlot("page-header", "Page header", "Title and intro above the bundle list.")],
  diagnose: [textSlot("page-header", "Page header", "Title and intro above the photo diagnosis.")],
  "product-detail": [],
  "bundle-detail": [],
  // 17.10 10.3d: the only editable copy; the form, order summary, pay button and order status stay locked and live.
  checkout: [textSlot("page-header", "Page header", "Title above the checkout form.")],
  "checkout-success": [textSlot("page-header", "No-order message", "Shown when this page is opened without an order (headline and helper text). The order status itself is locked.")],
  login: [],
  signup: [],
  "forgot-password": [],
  "reset-password": [],
  "verify-email": [],
  "profile-orders": [],
  returns: [
    textSlot("page-header", "Page header", "Title and intro above the shipping and returns policy."),
    // 17.10 10.3e (gap C5): the message shown while the store has not written a shipping/returns policy (headline = the sentence).
    textSlot("empty-state", "No-policy message", "Shown on this page while the store has not published a shipping or returns policy."),
  ],
  "policy-privacy": [textSlot("page-header", "Page header", "Title and intro above the privacy policy (the legal text itself is locked).")],
  "policy-terms": [textSlot("page-header", "Page header", "Title and intro above the terms of sale (the legal text itself is locked).")],
  chatbot: [],
  "not-found": [textSlot("page-header", "Message", "Headline and helper text of the 404 page.")],
};

const CORE_META: Record<string, { icon: string; category: BlockCategory }> = {
  hero: { icon: "layout-template", category: "hero" },
  "why-choose": { icon: "badge-check", category: "content" },
  "crop-solutions": { icon: "sprout", category: "catalog" },
  testimonials: { icon: "message-square-quote", category: "social-proof" },
  "chat-faq": { icon: "messages-square", category: "content" },
  newsletter: { icon: "mail", category: "conversion" },
  contact: { icon: "phone", category: "conversion" },
  story: { icon: "book-open", category: "content" },
  mission: { icon: "target", category: "content" },
  values: { icon: "heart-handshake", category: "content" },
  team: { icon: "users", category: "social-proof" },
  trust: { icon: "shield-check", category: "social-proof" },
  cta: { icon: "megaphone", category: "conversion" },
  "page-header": { icon: "heading", category: "page-header" },
  "cta-banner": { icon: "megaphone", category: "conversion" },
  "empty-state": { icon: "shopping-cart", category: "other" },
};

function buildCoreBlocks(): Record<string, BlockDefinition> {
  const out: Record<string, BlockDefinition> = {};
  for (const pageKey of Object.keys(CORE_PAGE_SPECS) as PageKey[]) {
    for (const spec of CORE_PAGE_SPECS[pageKey]) {
      const meta = CORE_META[spec.key] ?? { icon: "square", category: "other" as const };
      const existing = out[spec.key];
      if (existing) {
        (existing.allowedPages as PageKey[]).push(pageKey);
        existing.coreSpecs[pageKey] = spec;
        continue;
      }
      out[spec.key] = {
        type: spec.key,
        label: spec.label,
        icon: meta.icon,
        category: meta.category,
        fields: { bodyFields: spec.bodyFields, lists: spec.lists },
        variants: [],
        styleOptions: [],
        allowedPages: [pageKey],
        removable: false,
        maxPerPage: 1,
        locked: false,
        core: true,
        coreSpecs: { [pageKey]: spec },
      };
    }
  }
  return out;
}

const REGISTRY: Record<string, BlockDefinition> = buildCoreBlocks();

// 17.6 / 17.17 s2.15: a TEST-ONLY addable block so add / duplicate / delete are testable before the real block types arrive (17.12). Never registered outside NODE_ENV=test.
if (process.env.NODE_ENV === "test") {
  REGISTRY["test-text"] = {
    type: "test-text",
    label: "Test text",
    icon: "type",
    category: "content",
    fields: { bodyFields: [], lists: [] },
    variants: [],
    styleOptions: [],
    allowedPages: ["home", "about", "products", "case-studies"],
    removable: true,
    maxPerPage: 5,
    locked: false,
    core: false,
    coreSpecs: {},
    bodyMode: "text",
    hasImage: false,
  };
}

// 17.12: the owner-addable block types (core:false, removable). `render` is the BlockRenderer component id (components/storefront/blocks/BlockRenderer.tsx).
// 17.13: the content-page set also admits every custom page (`custom:<id>`): `includes` is widened for that key shape ONLY on this list, so the registry, content-service
// and the editor treat a custom page like any other content page. Existence of a given custom id is checked at the route boundary (resolveEditablePageKey), never here.
const CONTENT_PAGES: readonly PageKey[] = Object.defineProperty(["home", "about", "products", "case-studies"] as PageKey[], "includes", {
  value: function (this: PageKey[], k: unknown): boolean { return typeof k === "string" && (/^custom:[a-z0-9]{8,32}$/.test(k) || Array.prototype.indexOf.call(this, k) !== -1); },
  enumerable: false,
});
const linkField = (key: string, label: string): FieldSpec => ({ key, label, kind: "text", max: 200, validate: "link", hint: "A page like /products or an https:// address." });

REGISTRY["rich-text"] = {
  type: "rich-text",
  label: "Rich text",
  icon: "text",
  category: "content",
  // Heading = headline column; the Markdown body (bold, italic, lists, links, sub-headings) is the text body (cap BODY_TEXT_MAX).
  fields: { bodyFields: [], lists: [] },
  variants: ["default", "narrow"],
  styleOptions: ["spacing", "background", "alignment", "width", "textSize"],
  allowedPages: CONTENT_PAGES,
  removable: true,
  maxPerPage: 6,
  locked: false,
  core: false,
  coreSpecs: {},
  render: "rich-text",
  bodyMode: "text",
  hasImage: false,
};

REGISTRY["image-text"] = {
  type: "image-text",
  label: "Image and text",
  icon: "layout-panel-left",
  category: "content",
  fields: {
    bodyFields: [
      { key: "text", label: "Text", kind: "textarea", max: 1200 },
      { key: "buttonLabel", label: "Button label", kind: "text", max: 40 },
      linkField("buttonHref", "Button link"),
    ],
    lists: [],
  },
  variants: ["image-right", "image-left"],
  styleOptions: ["spacing", "background", "alignment", "width", "textSize", "buttonStyle"],
  allowedPages: CONTENT_PAGES,
  removable: true,
  maxPerPage: 6,
  locked: false,
  core: false,
  coreSpecs: {},
  render: "image-text",
  bodyMode: "json",
  hasImage: true,
};

REGISTRY["banner"] = {
  type: "banner",
  label: "Banner",
  icon: "megaphone",
  category: "conversion",
  // Headline + subheadline columns; up to two buttons.
  fields: {
    bodyFields: [
      { key: "buttonLabel", label: "Button label", kind: "text", max: 40 },
      linkField("buttonHref", "Button link"),
      { key: "secondaryLabel", label: "Second button label", kind: "text", max: 40 },
      linkField("secondaryHref", "Second button link"),
    ],
    lists: [],
  },
  variants: ["centered", "split"],
  styleOptions: ["spacing", "background", "alignment", "width", "textSize", "buttonStyle"],
  allowedPages: CONTENT_PAGES,
  removable: true,
  maxPerPage: 4,
  locked: false,
  core: false,
  coreSpecs: {},
  render: "banner",
  bodyMode: "json",
  hasImage: false,
};

// 17.12 (second batch): gallery, FAQ, feature cards, own testimonials, video, product highlights, contact info, divider. `render` ids map in BlockRenderer.
const textF = (key: string, label: string, max: number, extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, kind: "text", max, ...extra });
const areaF = (key: string, label: string, max: number): FieldSpec => ({ key, label, kind: "textarea", max });
function addable(d: Pick<BlockDefinition, "type" | "label" | "icon" | "category" | "variants" | "styleOptions" | "maxPerPage" | "bodyMode" | "hasImage"> & { bodyFields?: FieldSpec[]; lists?: ListSpec[] }): void {
  const { bodyFields = [], lists = [], ...rest } = d;
  REGISTRY[d.type] = { ...rest, fields: { bodyFields, lists }, allowedPages: CONTENT_PAGES, removable: true, locked: false, core: false, coreSpecs: {}, render: d.type };
}
const FULL_STYLE: readonly StyleOption[] = ["spacing", "background", "alignment", "width", "textSize"];

addable({
  type: "gallery", label: "Gallery", icon: "images", category: "content", variants: ["cols-3", "cols-2", "cols-4"], styleOptions: ["spacing", "background", "alignment", "width"], maxPerPage: 4, bodyMode: "json", hasImage: false,
  // 3-12 images (the cap is enforced here; fewer than 3 is a warning in the editor). alt empty + decorative "1" = decorative image.
  lists: [{ key: "images", label: "Images", itemLabel: "Image", max: 12, fields: [{ key: "image", label: "Image", kind: "image" }, textF("alt", "Description (alt text)", 125), textF("decorative", "Decorative", 1)] }],
});
addable({
  type: "faq", label: "FAQ accordion", icon: "circle-help", category: "content", variants: ["default", "narrow"], styleOptions: FULL_STYLE, maxPerPage: 1, bodyMode: "json", hasImage: false,
  lists: [{ key: "items", label: "Questions", itemLabel: "Question", max: 15, fields: [textF("question", "Question", 160), areaF("answer", "Answer (Markdown)", 1000)] }],
});
addable({
  type: "feature-cards", label: "Feature cards", icon: "layout-grid", category: "content", variants: ["cols-3", "cols-2"], styleOptions: FULL_STYLE, maxPerPage: 4, bodyMode: "json", hasImage: false,
  lists: [{ key: "items", label: "Cards", itemLabel: "Card", max: 6, fields: [{ key: "icon", label: "Icon", kind: "icon" }, textF("title", "Title", 80), areaF("text", "Text", 300), linkField("href", "Link (optional)")] }],
});
addable({
  type: "quotes", label: "Testimonials", icon: "quote", category: "social-proof", variants: ["cards", "stacked"], styleOptions: FULL_STYLE, maxPerPage: 3, bodyMode: "json", hasImage: false,
  lists: [{ key: "items", label: "Quotes", itemLabel: "Quote", max: 9, fields: [areaF("text", "Quote", 400), textF("name", "Name", 80), textF("role", "Role", 80), { key: "photo", label: "Photo (optional)", kind: "image" }] }],
});
addable({
  type: "video", label: "Video", icon: "play", category: "content", variants: ["default", "narrow"], styleOptions: ["spacing", "background", "alignment", "width"], maxPerPage: 4, bodyMode: "json", hasImage: false,
  bodyFields: [textF("url", "YouTube or Vimeo link", 200, { validate: "video", hint: "A youtube.com, youtu.be or vimeo.com link. Nothing else is accepted." }), textF("videoTitle", "Video title (for screen readers)", 100)],
});
addable({
  type: "product-highlights", label: "Product highlights", icon: "shopping-bag", category: "catalog", variants: ["default"], styleOptions: FULL_STYLE, maxPerPage: 3, bodyMode: "json", hasImage: false,
  lists: [{ key: "items", label: "Products", itemLabel: "Product", max: 8, fields: [textF("productId", "Product", 40)] }],
});
addable({
  type: "contact-info", label: "Contact and location", icon: "map-pin", category: "conversion", variants: ["default", "card"], styleOptions: FULL_STYLE, maxPerPage: 2, bodyMode: "json", hasImage: false,
  bodyFields: [areaF("address", "Address", 300), textF("phone", "Phone", 30, { validate: "phone" }), textF("email", "Email", 120, { validate: "email" }), areaF("hours", "Opening hours", 400)],
});
addable({
  type: "divider", label: "Divider / spacer", icon: "minus", category: "layout", variants: ["line", "dots", "space"], styleOptions: ["spacing", "background"], maxPerPage: 10, bodyMode: "text", hasImage: false,
});

// B3 (gap 8): starter content per addable block type (placeholder text the owner replaces; one list item where a list is present).
const BLOCK_DEFAULTS: Record<string, Record<string, string>> = {
  "test-text": { headline: "New section", body: "Write your text here." },
  "rich-text": { headline: "New section", body: "Write your text here." },
  "image-text": { headline: "New section", text: "Tell visitors about your farm, your products or your story in a few short sentences." },
  banner: { headline: "New section", subheadline: "Add a short supporting line." },
  gallery: { headline: "Gallery", "list:images:0:image": "", "list:images:0:alt": "", "list:images:0:decorative": "" },
  faq: { headline: "Frequently asked questions", "list:items:0:question": "New question", "list:items:0:answer": "Write the answer here." },
  "feature-cards": { headline: "New section", "list:items:0:icon": "TrendingUp", "list:items:0:title": "New feature", "list:items:0:text": "Describe it in a sentence.", "list:items:0:href": "" },
  quotes: { headline: "What farmers say", "list:items:0:text": "Write a short quote here.", "list:items:0:name": "Customer name", "list:items:0:role": "", "list:items:0:photo": "" },
  video: { headline: "New section", url: "", videoTitle: "" },
  "product-highlights": { headline: "Featured products", "list:items:0:productId": "" },
  "contact-info": { headline: "Contact us", address: "", phone: "", email: "", hours: "" },
  divider: { headline: "" },
};
for (const [type, d] of Object.entries(BLOCK_DEFAULTS)) if (REGISTRY[type]) REGISTRY[type].defaults = d;

export const BLOCK_REGISTRY: Readonly<Record<string, BlockDefinition>> = REGISTRY;

export function getBlockDefinition(type: string): BlockDefinition | undefined {
  return Object.prototype.hasOwnProperty.call(BLOCK_REGISTRY, type) ? BLOCK_REGISTRY[type] : undefined;
}
export function listBlockDefinitions(): BlockDefinition[] {
  return Object.values(BLOCK_REGISTRY);
}
/** Core block types of a page, in page order. */
export function getCoreBlockTypes(pageKey: PageKey): string[] {
  return SECTION_INVENTORY[pageKey].map((s) => s.key);
}
export function isCoreSection(pageKey: PageKey, sectionKey: string): boolean {
  return SECTION_INVENTORY[pageKey].some((s) => s.key === sectionKey);
}
/** Blocks an owner may add to a page (non-core, removable, allowed there). */
export function getAddableBlocks(pageKey: PageKey): BlockDefinition[] {
  return listBlockDefinitions().filter((b) => !b.core && b.allowedPages.includes(pageKey));
}

// ---------------------------------------------------------------------------------------------
// Back-compat derivations (re-exported from lib/cms/shared.ts)

// Forward-provisioned inventories (SRS-stated page sections). Live-data blocks (product grids, the
// cart line items, the order list, maps) are NEVER listed: they are not SectionContent-backed.
// 17.13: a custom page (`custom:<id>`) has NO core sections (every block is an owner-added block), so the inventory answers [] for that key shape instead of undefined.
export const SECTION_INVENTORY: Record<PageKey, SectionSpec[]> = new Proxy(CORE_PAGE_SPECS, {
  // 17.10 10.4: the global header / footer sections (page key "global") live in lib/cms/nav-model.ts, NOT in the block registry (they are not addable blocks).
  get: (t, k, r) => (k === "global" ? GLOBAL_SECTION_SPECS : typeof k === "string" && k.startsWith("custom:") && !Object.hasOwn(t, k) ? [] : Reflect.get(t, k, r)),
});

export function getSectionSpec(pageKey: PageKey, sectionKey: string): SectionSpec | undefined {
  return SECTION_INVENTORY[pageKey].find((s) => s.key === sectionKey);
}
