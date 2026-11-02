import { Hero } from "@/components/storefront/sections/Hero";
import { Categories } from "@/components/storefront/sections/Categories";
import { CropSolutions } from "@/components/storefront/sections/CropSolutions";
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

// Module 7.2 — the Storefront Home page, now tenant-dynamic. Sections render in normal document
// flow (Hero, then the tenant's ordered blocks). Categories and Products stay live-data blocks.
//
// Data sources:
//  - Pure-content sections: the tenant's own `home/*` SectionContent rows (Module 3.2's Redis
//    cache, 45s TTL — lib/storefront/home-content.ts).
//  - Categories / Products: the tenant's live Category / Product rows (lib/storefront/home-catalog.ts).
//
// Zero-state: a tenant with no categories (or no visible products) gets that section OMITTED, not
// an empty grid. A section whose SectionContent row the tenant set isVisible=false is omitted too.

export async function generateMetadata() {
  return buildPageMetadata("home"); // Module 9.6, SRS 3.10.4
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
  const preview = await isPreviewActiveFor(tenantId);
  const [chrome, catalog] = await Promise.all([getStorefrontChromeData(tenantId), getHomeCatalog(tenantId)]);
  const { content, order } = await getHomeRender(tenantId, chrome.tenantName || "our store", { preview });

  const hasCategories = catalog.categories.length > 0;

  // Module 9.6: render order is tenant-controlled (SectionContent.order, reordered in the Content
  // Editor). Categories / Products are live-data blocks pinned at the fixed slots 1 and 2.
  type Block = { key: string; order: number; node: ReactNode };
  const blocks: Block[] = [];
  if (content.hero) blocks.push({ key: "hero", order: order.hero, node: <Hero key="hero" content={content.hero} showCategoriesCta={hasCategories} /> });
  if (hasCategories) blocks.push({ key: "categories", order: HOME_CATALOG_SLOTS.categories, node: <Categories key="categories" categories={catalog.categories} /> });
  if (catalog.products.length > 0) blocks.push({ key: "products", order: HOME_CATALOG_SLOTS.products, node: <Products key="products" products={catalog.products} /> });
  if (content["why-choose"]) blocks.push({ key: "why-choose", order: order["why-choose"], node: <WhyChoose key="why-choose" content={content["why-choose"]} /> });
  if (content["crop-solutions"]) blocks.push({ key: "crop-solutions", order: order["crop-solutions"], node: <CropSolutions key="crop-solutions" content={content["crop-solutions"]} /> });
  if (content.testimonials) blocks.push({ key: "testimonials", order: order.testimonials, node: <Testimonials key="testimonials" content={content.testimonials} /> });
  if (content["chat-faq"]) blocks.push({ key: "chat-faq", order: order["chat-faq"], node: <ChatFAQ key="chat-faq" content={content["chat-faq"]} /> });
  if (content.newsletter) blocks.push({ key: "newsletter", order: order.newsletter, node: <Newsletter key="newsletter" content={content.newsletter} /> });
  if (content.contact) blocks.push({ key: "contact", order: order.contact, node: <Contact key="contact" content={content.contact} /> });
  blocks.sort((a, b) => a.order - b.order); // stable: ties keep the insertion (default) order

  return <>{blocks.map((block) => block.node)}</>;
}
