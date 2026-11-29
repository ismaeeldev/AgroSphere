import { realStories } from "@/lib/storefront/real-stories";
import { Hero } from "@/components/storefront/sections/Hero";
import { Categories } from "@/components/storefront/sections/Categories";
import { CropSolutions } from "@/components/storefront/sections/CropSolutions";
import { HomeBundles } from "@/components/storefront/sections/HomeBundles";
import { listStorefrontBundles } from "@/lib/bundles/server";
import { getHomeTrust } from "@/lib/storefront/home-trust";
import { StatsBand, type StatIcon } from "@/components/storefront/sections/StatsBand";
import { Products } from "@/components/storefront/sections/Products";
import { WhyChoose } from "@/components/storefront/sections/WhyChoose";
import { Testimonials } from "@/components/storefront/sections/Testimonials";
import { Newsletter } from "@/components/storefront/sections/Newsletter";
import { ChatFAQ } from "@/components/storefront/sections/ChatFAQ";
import { Contact } from "@/components/storefront/sections/Contact";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";
import { getStorefrontChromeData } from "@/lib/storefront/chrome-data";
import { getHomeRender, HOME_CATALOG_SLOTS } from "@/lib/storefront/home-content";
import { isPreviewActiveFor } from "@/lib/cms/preview-token";
import { buildPageMetadata } from "@/lib/storefront/page-config";
import type { ReactNode } from "react";
import { getHomeCatalog } from "@/lib/storefront/home-catalog";
import { getPaymentReadiness } from "@/lib/checkout/readiness";
import { getStorePolicies } from "@/lib/store-policies/server";
import { getStorefrontChatbot } from "@/lib/ai/chat/storefront-gate";
import type { HeroFact } from "@/components/storefront/sections/Hero";

// Module 7.2 — the Storefront Home page, now tenant-dynamic. Sections render in normal document
// flow (Hero, then the tenant's ordered blocks). Categories and Products stay live-data blocks.
//
// Data sources:
//  - Pure-content sections: the tenant's own `home/*` SectionContent rows (Next.js Data Cache,
//    tag `section-content:{tenantId}`, SRS 5.10.2 — lib/storefront/home-content.ts).
//  - Categories / Products: the tenant's live Category / Product rows (lib/storefront/home-catalog.ts).
//
// Zero-state: a tenant with no categories (or no visible products) gets that section OMITTED, not
// an empty grid. A section whose SectionContent row the tenant set isVisible=false is omitted too.

// Old seeded copy that asserted things no store verified (certification, delivery speed, bulk discounts, drying times, invented support hours). Stores that kept it
// get it filtered out at render; stores that wrote their own text are untouched.
const SEEDED_FAQ_ANSWERS = new Set([
  "Yes. Our products are certified and tested. Used according to the dosage on the label, they are safe and highly effective.",
  "Most orders are processed within 24 hours and delivered directly to your farm within 2-3 business days.",
  "Absolutely. Our agronomists can help you pick the right product, and you can also use our AI assistant for instant guidance.",
  "Yes, we offer special pricing for large-scale farmers and cooperatives. Contact us for a custom quote.",
  "Our Organic Crop Care range is made for organic farming. Check each product's label for its certification.",
  "Many of our products are rainfast once dry. Allow at least 2 hours of drying time before rainfall for full effect.",
]);
const SEEDED_HOURS = "Mon-Fri: 8AM - 6PM, Sat: 9AM - 2PM";

export async function generateMetadata() {
  return { alternates: { canonical: "/" }, ...(await buildPageMetadata("home")) }; // Module 9.6, SRS 3.10.4 (+ SF-A canonical)
}

export default async function Home() {
  // The page re-resolves the tenant itself rather than trusting the layout to have blocked a
  // suspended/deleted tenant: App Router renders layout and page segments independently, so the
  // layout's early SuspendedStoreBlock return does not stop this function from running. A
  // non-active tenant gets nothing read and nothing rendered (the layout shows the block page).
  // React cache() makes this the same lookup the layout already did.
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") return null;
  const { tenantId } = resolved.tenant;

  // Module 9.6: a valid agrosphere_preview_token issued for THIS tenant renders DRAFT revisions
  // (uncached); everyone else gets only live published rows. Standing rule for every page module.
  // SF-C: ONE parallel wave. The uncached Neon read (catalog) starts together with the cached ones; the CMS read only needs the (cached) store name + preview flag, so it chains off those two
  // instead of waiting for the catalog / readiness / chatbot gate as before.
  const previewP = isPreviewActiveFor(tenantId);
  const chromeP = getStorefrontChromeData(tenantId);
  const homeP = Promise.all([previewP, chromeP]).then(([preview, chrome]) => getHomeRender(tenantId, chrome.tenantName || "our store", { preview }));
  // Bundles are optional and plan-gated (empty on plans without them); a failed read must never take the home page down.
  const bundlesP = listStorefrontBundles(tenantId).catch(() => []);
  const [chrome, catalog, policies, chatbot, readiness, { content, order }, bundles, trust] = await Promise.all([chromeP, getHomeCatalog(tenantId), getStorePolicies(tenantId), getStorefrontChatbot(resolved.tenant), getPaymentReadiness(tenantId), homeP, bundlesP, getHomeTrust(tenantId)]);

  const hasCategories = catalog.categories.length > 0;
  // SF-C: hero trust points come ONLY from live data (product count, the tenant's own delivery text, a configured support contact). Max 3.
  // F-2165: store-wide totals (the category list is capped at six, the totals are not).
  const totalVisible = catalog.totals.products;
  const heroFacts: HeroFact[] = [];
  if (totalVisible > 0) heroFacts.push({ kind: "products", text: `${totalVisible} product${totalVisible === 1 ? "" : "s"} in ${catalog.totals.categories} categor${catalog.totals.categories === 1 ? "y" : "ies"}` });
  if (policies.deliveryLeadTime) heroFacts.push({ kind: "delivery", text: policies.deliveryLeadTime });
  if (chrome.support.phone || chrome.support.email) heroFacts.push({ kind: "support", text: chrome.support.hours ? `Support: ${chrome.support.hours}` : "Talk to the store" });

  // Render order is tenant-controlled (SectionContent.order, reordered in the Content Editor, Module 9.6).
  // Categories / Products are live-data blocks pinned at fixed slots; the stats band follows Why Choose.
  type Block = { key: string; order: number; node: ReactNode };
  const blocks: Block[] = [];
  if (content.hero) blocks.push({ key: "hero", order: order.hero, node: <Hero key="hero" content={content.hero} showCategoriesCta={hasCategories} diagnoseLive={resolved.tenant.plan === "business" && resolved.tenant.diagnosisEnabled} chatLive={chatbot.live} products={catalog.products} facts={heroFacts} notice={readiness.ready || readiness.isDemo || readiness.reason === "store_closed" ? null : "Checkout is paused. Browse freely or contact the store."} /> });
  if (hasCategories) blocks.push({ key: "categories", order: HOME_CATALOG_SLOTS.categories, node: <Categories key="categories" categories={catalog.categories} /> });
  if (content["why-choose"]) blocks.push({ key: "why-choose", order: order["why-choose"], node: <WhyChoose key="why-choose" content={content["why-choose"]} imageUrl={content.hero?.imageUrl ?? null} /> });
  // SF-C honesty: the seeded sample stories (invented names, yields) are never shown on a real store; a tenant that replaced them (or the demo store) keeps the section.
  // F-2767: filter the seeded samples one by one (a single real story must not un-hide the invented ones).
  const shownStories = content.testimonials ? realStories(content.testimonials.body.items, resolved.subdomain === "demo") : [];
  if (content.testimonials && shownStories.length > 0) blocks.push({ key: "testimonials", order: order.testimonials, node: <Testimonials key="testimonials" content={{ ...content.testimonials, body: { ...content.testimonials.body, items: shownStories } }} /> });
  if (content.newsletter) blocks.push({ key: "newsletter", order: order.newsletter, node: <Newsletter key="newsletter" content={content.newsletter} /> });

  // Live store numbers (never invented): visible products, categories, plus the tenant's own hero stat labels.
  const totalProducts = catalog.totals.products;
  const statItems: { value: number | string; label: string; icon: StatIcon }[] = [];
  if (totalProducts > 0) statItems.push({ value: totalProducts, label: "Products in store", icon: "boxes" });
  if (hasCategories) statItems.push({ value: catalog.totals.categories, label: "Product categories", icon: "layers" });
  (content.hero?.body.stats ?? []).slice(0, 2).forEach((st, i) => statItems.push({ value: st.value, label: st.label, icon: i === 0 ? "shield" : "leaf" }));
  // More live numbers so the band is never a couple of figures with empty space: customer reviews + their average, bundles, published results. Four at most.
  if (trust.reviews > 0) statItems.push({ value: trust.reviews, label: "Verified customer reviews", icon: "star" });
  if (trust.reviews > 0 && trust.averageRating !== null) statItems.push({ value: `${trust.averageRating.toFixed(1)} / 5`, label: "Average rating", icon: "star" });
  if (bundles.length > 0) statItems.push({ value: bundles.length, label: bundles.length === 1 ? "Ready-made bundle" : "Ready-made bundles", icon: "bundle" });
  if (trust.caseStudies > 0) statItems.push({ value: trust.caseStudies, label: trust.caseStudies === 1 ? "Farm result shared" : "Farm results shared", icon: "story" });
  statItems.splice(4);
  if (statItems.length >= 2) blocks.push({ key: "stats", order: order["why-choose"] + 0.5, node: <StatsBand key="stats" stats={statItems} /> });

  if (catalog.products.length > 0) blocks.push({ key: "products", order: HOME_CATALOG_SLOTS.products, node: <Products key="products" products={catalog.products} /> });
  // Bundles sit immediately above the Solution finder (a half step before it, so a tenant who reorders the finder keeps the bundles right above it).
  if (bundles.length > 0) blocks.push({ key: "bundles", order: (content["crop-solutions"] ? order["crop-solutions"] : HOME_CATALOG_SLOTS.products + 1) - 0.5, node: <HomeBundles key="bundles" bundles={bundles} total={bundles.length} /> });
  if (content["crop-solutions"]) blocks.push({ key: "crop-solutions", order: order["crop-solutions"], node: <CropSolutions key="crop-solutions" content={content["crop-solutions"]} categories={catalog.categories.map((c) => ({ id: c.id, name: c.name }))} /> });
  const isDemoStore = resolved.subdomain === "demo";
  const faqContent = content["chat-faq"] ? { ...content["chat-faq"], body: { ...content["chat-faq"].body, items: content["chat-faq"].body.items.filter((i) => isDemoStore || !SEEDED_FAQ_ANSWERS.has(i.answer)) } } : null;
  if (faqContent && faqContent.body.items.length > 0) blocks.push({ key: "chat-faq", order: order["chat-faq"], node: <ChatFAQ key="chat-faq" content={faqContent} /> });
  // Contact: the tenant's real support hours replace any seeded invented ones; nothing is added when the tenant has not set hours.
  const contactContent = content.contact
    ? { ...content.contact, body: { ...content.contact.body, details: [...content.contact.body.details.filter((d) => d.value !== SEEDED_HOURS), ...(chrome.support.hours ? [{ icon: "Clock", title: "Support hours", value: chrome.support.hours }] : [])] } }
    : null;
  if (contactContent) blocks.push({ key: "contact", order: order.contact, node: <Contact key="contact" content={contactContent} /> });
  blocks.sort((a, b) => a.order - b.order); // stable: ties keep the insertion (default) order

  // SF3: Organization (+ FAQPage when the tenant has FAQ items) structured data. JSON-LD is an inert data block (CSP-safe).
  const faqItems = faqContent?.body.items ?? [];
  const ld: Record<string, unknown>[] = [{ "@context": "https://schema.org", "@type": "Organization", name: chrome.tenantName || undefined, email: chrome.support?.email || undefined, telephone: chrome.support?.phone || undefined }];
  if (faqItems.length > 0) ld.push({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqItems.map((q) => ({ "@type": "Question", name: q.question, acceptedAnswer: { "@type": "Answer", text: q.answer } })) });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, "\\u003c") }} />
      {blocks.map((block) => block.node)}
    </>
  );
}
