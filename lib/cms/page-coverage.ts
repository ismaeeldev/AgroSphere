// Module 17 / 17.10 step 10.0 + 10.1: the storefront coverage table. SINGLE source of truth for "which storefront route is which kind of page".
// Pure (no server imports). tests/cms/cms-page-coverage.test.mts enumerates app/(storefront)/**/page.tsx and fails when a route is missing here.
//
// Kinds (17.10): A content page, B templated data page, C functional page (cart, checkout, auth, account), "global" shared header/footer region.
// `route` is the INTERNAL path under app/(storefront) with route groups removed; `publicPath` is what a visitor (and the editor canvas) loads.
// Only About differs: internal /our-story, public /about (proxy rewrite). Dynamic segments stay as [id] in both columns.

export type PageKind = "A" | "B" | "C" | "global";
export type SlotName = "main" | "above-content" | "below-content" | "below-details";
export type LockedRegionSpec = { id: string; label: string };

export type CoverageEntry = {
  /** Internal route, route groups stripped ("/" for home). */
  route: string;
  /** Public path (what the canvas loads). */
  publicPath: string;
  /** CMS page key, or null where the route shares no key yet (documented in `note`). */
  pageKey: string | null;
  kind: PageKind;
  /** Named slots where owner blocks may live. Empty for pages whose only editable layer is text. */
  slots: readonly SlotName[];
  /** Regions the owner can never remove, reorder into, or inject blocks inside. */
  locked: readonly LockedRegionSpec[];
  note?: string;
};

const AB: readonly SlotName[] = ["above-content", "below-content"];
const L = (id: string, label: string): LockedRegionSpec => ({ id, label });

/** 17.13: every custom page (`custom:<id>`) is one Kind A page at /p/[slug]; its blocks live in the two stacked slots (same names as every non-Home page: getPageSlots). */
export const CUSTOM_PAGE_COVERAGE: CoverageEntry = { route: "/p/[slug]", publicPath: "/p/[slug]", pageKey: null, kind: "A", slots: AB, locked: [], note: "custom pages: pageKey custom:<id> (CustomPage row), see 17.13" };
const CUSTOM_KEY_SHAPE = /^custom:[a-z0-9]{8,32}$/;

export const PAGE_COVERAGE: readonly CoverageEntry[] = [
  { route: "/", publicPath: "/", pageKey: "home", kind: "A", slots: ["main"], locked: [L("catalog-blocks", "Categories, product grid and bundles (live)")] },
  { route: "/our-story", publicPath: "/about", pageKey: "about", kind: "A", slots: ["main"], locked: [] },
  { route: "/products", publicPath: "/products", pageKey: "products", kind: "B", slots: AB, locked: [L("product-grid", "Product grid, filters, sort, pagination, search (live)")] },
  { route: "/products/[id]", publicPath: "/products/[id]", pageKey: "product-detail", kind: "B", slots: [...AB, "below-details"], locked: [L("product-core", "Gallery, title, price, stock, variants, add to cart (live)")] },
  { route: "/bundles", publicPath: "/bundles", pageKey: "bundles", kind: "B", slots: AB, locked: [L("bundle-grid", "Bundle list (live)")] },
  { route: "/bundles/[id]", publicPath: "/bundles/[id]", pageKey: "bundle-detail", kind: "B", slots: AB, locked: [L("bundle-core", "Bundle contents, price, add to cart (live)")] },
  { route: "/case-studies", publicPath: "/case-studies", pageKey: "case-studies", kind: "B", slots: AB, locked: [L("case-study-list", "Case study list (live)")] },
  { route: "/case-studies/[id]", publicPath: "/case-studies/[id]", pageKey: "case-studies", kind: "B", slots: AB, locked: [L("case-study-body", "Case study body (tenant data)")], note: "shares the case-studies key" },
  { route: "/nearby-help", publicPath: "/nearby-help", pageKey: "nearby-help", kind: "B", slots: AB, locked: [L("officer-map", "Map and field officer list (live)")] },
  { route: "/field-officers/[id]", publicPath: "/field-officers/[id]", pageKey: "nearby-help", kind: "B", slots: AB, locked: [L("officer-card", "Field officer profile (live)")], note: "shares the nearby-help key" },
  { route: "/precision-dose", publicPath: "/precision-dose", pageKey: "precision-dose", kind: "B", slots: AB, locked: [L("dose-calculator", "Dosage calculator")] },
  { route: "/diagnose", publicPath: "/diagnose", pageKey: "diagnose", kind: "B", slots: AB, locked: [L("diagnose-tool", "Upload and results")] },
  { route: "/chatbot", publicPath: "/chatbot", pageKey: "chatbot", kind: "C", slots: AB, locked: [L("chat-widget", "Chat widget")] },
  { route: "/cart", publicPath: "/cart", pageKey: "cart", kind: "C", slots: AB, locked: [L("cart-core", "Line items, totals, coupon, checkout button")] },
  { route: "/checkout", publicPath: "/checkout", pageKey: "checkout", kind: "C", slots: AB, locked: [L("checkout-core", "Address and payment form, order summary, pay button")] },
  { route: "/checkout/success", publicPath: "/checkout/success", pageKey: "checkout-success", kind: "C", slots: AB, locked: [L("order-confirmation", "Order confirmation details")] },
  { route: "/login", publicPath: "/login", pageKey: "login", kind: "C", slots: ["above-content", "below-content"], locked: [L("login-form", "Sign-in form")] },
  { route: "/signup", publicPath: "/signup", pageKey: "signup", kind: "C", slots: AB, locked: [L("signup-form", "Sign-up form")] },
  { route: "/forgot-password", publicPath: "/forgot-password", pageKey: "forgot-password", kind: "C", slots: AB, locked: [L("forgot-form", "Password reset request form")] },
  { route: "/reset-password", publicPath: "/reset-password", pageKey: "reset-password", kind: "C", slots: AB, locked: [L("reset-form", "New password form")] },
  { route: "/verify-email/confirm", publicPath: "/verify-email/confirm", pageKey: "verify-email", kind: "C", slots: AB, locked: [L("verify-core", "Verification token handling")] },
  { route: "/profile", publicPath: "/profile", pageKey: "profile", kind: "C", slots: AB, locked: [L("account-core", "Account data and addresses")] },
  { route: "/profile/orders", publicPath: "/profile/orders", pageKey: "profile-orders", kind: "C", slots: AB, locked: [L("order-list", "Order list")] },
  { route: "/profile/orders/[id]", publicPath: "/profile/orders/[id]", pageKey: "profile-orders", kind: "C", slots: AB, locked: [L("order-detail", "Order detail and actions")] },
  { route: "/returns", publicPath: "/returns", pageKey: "returns", kind: "C", slots: AB, locked: [L("return-flow", "Return request flow")], note: "A/C: policy copy is editable, the request flow is not" },
  { route: "/policies/privacy", publicPath: "/policies/privacy", pageKey: "policy-privacy", kind: "A", slots: AB, locked: [L("legal-text", "Platform legal text when the tenant has none")] },
  { route: "/policies/terms", publicPath: "/policies/terms", pageKey: "policy-terms", kind: "A", slots: AB, locked: [L("legal-text", "Platform legal text when the tenant has none")] },
  { route: "/newsletter/confirm", publicPath: "/newsletter/confirm", pageKey: null, kind: "C", slots: [], locked: [L("token-handling", "Confirmation token handling")], note: "DECIDED (10.1): functional-only, no CMS page key (the SQL CHECK has none and mapping to another key would let that key's edits leak here); copy stays built in" },
  { route: "/newsletter/unsubscribe", publicPath: "/newsletter/unsubscribe", pageKey: null, kind: "C", slots: [], locked: [L("token-handling", "Unsubscribe token handling")], note: "DECIDED (10.1): functional-only, no CMS page key (see /newsletter/confirm); copy stays built in" },
  CUSTOM_PAGE_COVERAGE,
  { route: "/[...notFound]", publicPath: "/*", pageKey: "not-found", kind: "A", slots: ["main"], locked: [], note: "404 template; real targets are not-found.tsx and error.tsx" },
];

/** Shared regions (kind "global"): one `global` page-key row set, sections header and footer only. Not routes. */
export const GLOBAL_COVERAGE: readonly CoverageEntry[] = [
  { route: "(global:header)", publicPath: "*", pageKey: "global", kind: "global", slots: [], locked: [L("logo", "Logo"), L("icons", "Search, cart and account icons"), L("store-closed-notice", "Closed-store notice")] },
  { route: "(global:footer)", publicPath: "*", pageKey: "global", kind: "global", slots: [], locked: [L("policy-links", "Privacy, terms and returns links"), L("legal-line", "Licence and legal-entity line")] },
];

// ---- page keys (10.1) -----------------------------------------------------------------------------------------------------------------
/** Keys the DB CHECK (migration 20261213000200_module17_core) already allows beyond today's shared.ts PAGE_KEYS: the 17.10 extension set. */
export const EXTENDED_PAGE_KEYS = [
  "product-detail", "bundles", "bundle-detail", "checkout", "checkout-success", "login", "signup", "forgot-password", "reset-password",
  "verify-email", "profile-orders", "returns", "policy-privacy", "policy-terms", "diagnose", "chatbot", "not-found",
] as const;
/** The 8 keys shared.ts PAGE_KEYS holds today (kept in sync by the parity test). */
export const BASE_PAGE_KEYS = ["home", "products", "case-studies", "nearby-help", "precision-dose", "cart", "profile", "about"] as const;
/** Every key the SQL CHECK allows (the documented superset). */
export const ALL_PAGE_KEYS: readonly string[] = [...BASE_PAGE_KEYS, ...EXTENDED_PAGE_KEYS];

export function coverageFor(route: string): CoverageEntry | undefined {
  return PAGE_COVERAGE.find((e) => e.route === route);
}
export function coverageForPageKey(pageKey: string): CoverageEntry[] {
  if (CUSTOM_KEY_SHAPE.test(pageKey)) return [{ ...CUSTOM_PAGE_COVERAGE, pageKey }];
  if (pageKey === "global") return [...GLOBAL_COVERAGE]; // 17.10 10.4: the shared header / footer (no slots; locked: logo, icons, closed notice, policy links, legal line)
  return PAGE_COVERAGE.filter((e) => e.pageKey === pageKey);
}
/** Slots of a page key (union across routes that share the key). */
export function slotsForPageKey(pageKey: string): SlotName[] {
  return [...new Set(coverageForPageKey(pageKey).flatMap((e) => e.slots))];
}
export function lockedRegionsForPageKey(pageKey: string): LockedRegionSpec[] {
  const m = new Map<string, LockedRegionSpec>();
  for (const e of coverageForPageKey(pageKey)) for (const l of e.locked) m.set(l.id, l);
  return [...m.values()];
}
