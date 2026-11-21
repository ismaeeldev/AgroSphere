// Public changelog: product facts only (each entry describes something that exists in the running platform). Deliberately undated:
// the entries are grouped by area, newest area first, and no release date is asserted.
export interface ChangelogEntry {
  id: string;
  area: string;
  title: string;
  summary: string;
  points: string[];
  plan?: string;
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: "stripe-fees",
    area: "Payments",
    title: "No commission: Stripe's fee passed through at cost",
    summary: "AgroSphere no longer takes a percentage of your sales. You pay your monthly plan; Stripe's card processing fee is passed through at cost.",
    points: ["Stripe's fee is shown on every order", "The Finance page shows gross sales, Stripe fees and net to you", "Orders are paid out through Stripe to your own connected account"],
  },
  {
    id: "analytics",
    area: "Insights",
    title: "Advanced analytics",
    summary: "Understand repeat purchases from your own order history.",
    points: ["Cohort retention by sign-up month", "Customer lifetime value, with refunds netted out", "Product trend and diagnosis funnel views"],
    plan: "Business",
  },
  {
    id: "ai-diagnosis",
    area: "AI agronomy",
    title: "Image diagnosis with a safe fallback",
    summary: "Farmers photograph a crop problem and get a likely diagnosis with matching products from your catalogue.",
    points: ["Below the confidence floor, farmers are routed to a field officer instead of given a guess", "Every diagnosis is logged in a reviewable diagnosis log", "An AI chat assistant answers from your own documents"],
    plan: "Business",
  },
  {
    id: "field-officers",
    area: "Field network",
    title: "Verified field officers on a map",
    summary: "List the agronomists farmers can call and show them on an interactive Nearby Help map.",
    points: ["Verified badge and ratings stay with your company", "Coverage is shown on the map with how to reach each officer"],
    plan: "Standard and up",
  },
  {
    id: "dose",
    area: "Storefront",
    title: "Precision dose calculator",
    summary: "Crop, field area and infestation level in; an exact per-product dose out, from base rates and multipliers you set.",
    points: ["Dosage guidance configured per product", "Available on every plan"],
  },
  {
    id: "storefront",
    area: "Storefront",
    title: "Branded, themeable storefronts",
    summary: "Each company gets its own store on its own subdomain, themed to its colours, fonts and logo.",
    points: ["Catalogue, categories, bundles and case studies you control", "Mobile-first pages for farmers on phones", "Search-friendly pages with structured data"],
  },
  {
    id: "operations",
    area: "Operations",
    title: "Orders, inventory and finance in one dashboard",
    summary: "Run the whole business with roles for owners, admins, order and finance staff.",
    points: ["Order workflow from payment to delivery, with CSV export and invoices", "Low-stock alerts and bulk CSV import", "Refunds, disputes and payout reconciliation", "Staff audit log"],
  },
  {
    id: "security",
    area: "Security",
    title: "Isolation and account protection",
    summary: "Company data is isolated at the database level, and platform administration requires multi-factor authentication.",
    points: ["Per-company data isolation", "Strict content security policy on every page", "Details on the Security and Trust page"],
  },
];
