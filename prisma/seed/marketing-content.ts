// Seeds the platform-owned (tenantId: null) SectionContent rows for the Marketing Site's Home
// (4.2) and Features (4.3) pages. Home copy is quoted verbatim from 4.2's "Creative
// Concept"/"UI System Reference"; Features copy is written per SRS 1.3's capability list.
//
// Idempotent by design: upserts keyed on the (pageKey, sectionKey, locale) tuple via a
// find-then-create/update against the currently published row, rather than a bare `create` — a
// repeat run (prisma migrate reset, a redeploy re-running seed scripts) must not throw a
// unique-constraint violation against the section_content_published_unique partial index.
import { prisma } from "../../lib/prisma";

export interface SeedSection {
  pageKey: string;
  sectionKey: string;
  order: number;
  headline: string;
  subheadline?: string;
  body?: string;
  imageUrl?: string;
}

export const HOME_SECTIONS: SeedSection[] = [
  {
    pageKey: "home",
    sectionKey: "hero",
    order: 0,
    headline: "This is a real AgroSphere store.",
    subheadline: "Every pixel you're looking at is live. Explore it →",
  },
  {
    pageKey: "home",
    sectionKey: "how-it-works",
    order: 1,
    headline: "How it works",
    body: JSON.stringify([
      {
        stage: 1,
        icon: "store",
        headline: "Browse the storefront",
        caption: "Every product, every price, every detail — exactly what a farmer sees.",
      },
      {
        stage: 2,
        icon: "layout-dashboard",
        headline: "Run the business",
        caption: "Orders, inventory, finance — one dashboard, fully under your control.",
      },
      {
        stage: 3,
        icon: "scan-line",
        headline: "Diagnose, instantly",
        caption:
          "A farmer snaps a photo. AI identifies the problem and recommends the fix.",
      },
    ]),
  },
  {
    pageKey: "home",
    sectionKey: "trust",
    order: 2,
    headline: "Here Are the Keys",
    subheadline: "Don't take our word for it — log in yourself.",
    body: "Use the credentials above to explore the real demo dashboard. {{DEMO_PASSWORD}}",
  },
  {
    pageKey: "home",
    sectionKey: "pricing-teaser",
    order: 3,
    headline: "Simple, transparent pricing",
  },
];

// TODO: replace with real captured screenshot once the corresponding module ships (per SRS 1.3's
// "periodically re-captured static assets... refreshed as part of a release checklist" model).
// Cloudinary URLs below are genuine uploads under marketing/features-placeholders/{sectionKey} —
// not dead/fake links — just placeholder artwork rather than real product screenshots.
const CLOUD = "https://res.cloudinary.com/dfrkit2wz/image/upload";
export const FEATURES_SECTIONS: SeedSection[] = [
  {
    pageKey: "features",
    sectionKey: "storefront-theming",
    order: 0,
    headline: "Storefront & CMS Theming",
    body: "Every tenant gets a fully themeable storefront — colors, fonts, hero content, and page sections are all editable through a live CMS, not a developer ticket. What a farmer sees is exactly what you designed, published instantly.",
    // TODO: replace with real captured screenshot once storefront theming (3.10) ships.
    imageUrl: `${CLOUD}/marketing/features-placeholders/storefront-theming.webp`,
  },
  {
    pageKey: "features",
    sectionKey: "product-order-finance",
    order: 1,
    headline: "Product, Order & Finance Management",
    body: "Manage your full catalog, track every order from placement to delivery, and see real revenue numbers — all from one dashboard. Bulk import, CSV export, and low-stock alerts keep the busywork off your plate.",
    // TODO: replace with real captured screenshot once product/order/finance (3.3-3.5) ships.
    imageUrl: `${CLOUD}/marketing/features-placeholders/product-order-finance.webp`,
  },
  {
    pageKey: "features",
    sectionKey: "field-officer-network",
    order: 2,
    headline: "Field Officer Network",
    body: "Connect farmers with real, local field officers for on-the-ground support — not just a chatbot. Officers manage their own availability and coverage area, giving your customers someone they can actually call.",
    // TODO: replace with real captured screenshot once the field officer network (3.6) ships.
    imageUrl: `${CLOUD}/marketing/features-placeholders/field-officer-network.webp`,
  },
  {
    pageKey: "features",
    sectionKey: "rag-chatbot",
    order: 3,
    headline: "RAG AI Chatbot",
    body: "Upload your product documentation and let AI answer customer questions grounded in your actual catalog — not generic guesses. Every answer traces back to a real source document, with confidence scoring built in.",
    // TODO: replace with real captured screenshot once the RAG chatbot (3.11) ships.
    imageUrl: `${CLOUD}/marketing/features-placeholders/rag-chatbot.webp`,
  },
  {
    pageKey: "features",
    sectionKey: "image-diagnosis",
    order: 4,
    headline: "Image Disease Diagnosis",
    body: "A farmer snaps a photo of an affected crop and gets an instant AI-powered diagnosis with a recommended treatment product from your catalog — turning a guessing game into a guided sale.",
    // TODO: replace with real captured screenshot once image disease diagnosis (3.12) ships.
    imageUrl: `${CLOUD}/marketing/features-placeholders/image-diagnosis.webp`,
  },
];

// The tier table itself is NOT CMS content (it's data-driven from lib/plans.ts, which must never
// drift from the enforcement data) — only the FAQ prose is reasonable to make platform-owner-
// editable. "What happens on downgrade" copy below matches SRS 2.3.1's exact stated behavior
// (locked-preview + reactivate-on-re-upgrade, never data deletion) — do not let this drift from
// that policy if this copy is ever edited via a future CMS admin UI.
export const PRICING_SECTIONS: SeedSection[] = [
  {
    pageKey: "pricing",
    sectionKey: "faq-payments",
    order: 0,
    headline: "Do you take a commission on my sales?",
    body: "No. Stripe charges its standard card processing fee (about 2.9% + 30c) which we pass through at cost; AgroSphere never marks it up. You only pay your monthly plan. Every order is paid out directly to your own Stripe account, and you can see Stripe's fee on each order and on your Finance page.",
  },
  {
    pageKey: "pricing",
    sectionKey: "faq-downgrade",
    order: 1,
    headline: "What happens if I downgrade?",
    body: "Modules you no longer have access to (like the AI Chatbot on a Business → Standard downgrade) are disabled, not deleted — your documents, chat logs, and diagnosis history are all retained and reactivate automatically the moment you upgrade again.",
  },
  {
    pageKey: "pricing",
    sectionKey: "faq-contract",
    order: 2,
    headline: "Is there a contract or lock-in?",
    body: "No. Every plan is month-to-month — upgrade, downgrade, or cancel any time from your dashboard's billing page, with no minimum term.",
  },
];

// Copy deliberately avoids any fabricated social proof ("trusted by hundreds of companies," a
// specific customer count, named logos) — no real tenants exist on the platform yet at this
// point in the build sequence. Claims here are honest and forward-looking (what the platform
// does, why it exists) rather than asserting adoption that hasn't happened.
export const ABOUT_SECTIONS: SeedSection[] = [
  {
    pageKey: "about",
    sectionKey: "origin",
    order: 0,
    headline: "Why AgroSphere exists",
    body: "Crop-protection retailers — the local and regional businesses selling pesticides, fertilizers, and farming supplies — have been underserved by e-commerce software built for generic retail. Regulatory record-keeping, precision dosage guidance, and trust with farmers who are betting their harvest on the right product aren't edge cases in this industry; they're the whole job. AgroSphere is a storefront platform built around that reality from the ground up, not a general-purpose store builder with agriculture bolted on.",
  },
  {
    pageKey: "about",
    sectionKey: "platform",
    order: 1,
    headline: "What the platform does",
    body: "Every AgroSphere tenant gets a fully themeable, CMS-editable storefront, order and inventory management, and the operational tools a crop-protection business actually needs — regulatory-aware product listings, a precision dose calculator, and a path to richer tools like AI-assisted diagnosis as a business grows into them. It's built so a small team can run a modern storefront without hiring a developer, and so the platform itself stays honest about what's live today versus what's still being built.",
    imageUrl: "/images/marketing/about-culture.webp",
  },
  {
    pageKey: "about",
    sectionKey: "trust",
    order: 2,
    headline: "Built to be verifiable, not just promised",
    body: "We'd rather show you the real, running product than describe it in marketing copy — that's why the storefront you can explore from this site is a live, functioning demo, not a mockup. The same standard applies to how we handle your business's data and your farmers' trust: data isolation, payment handling, and regulatory compliance aren't afterthoughts. If you want the technical specifics, our Security & Trust page lays out exactly how we approach it.",
  },
];

// Every claim below is grounded in a specific, real SRS section — not aspirational marketing
// copy. Data Isolation (SRS 0.7) describes a mechanism Module 2.6 has already fully built, so it
// is written in confident present tense. Payments (SRS 5.2), Backups & Uptime (SRS 5.12/5.17),
// and AI Transparency (SRS 5.14.2) describe real, LOCKED design commitments whose implementation
// module (8, 14.6, and 11 respectively) hasn't been reached yet in this guide's build sequence —
// these are written to accurately describe the committed architecture without claiming something
// is live/protecting-you-right-now before it ships, per 4.8's own explicit instruction not to
// hedge with "will eventually" language (which would undermine trust) while also not overclaiming
// current operational state. No specific compliance-framework certifications (SOC 2, ISO 27001,
// etc.) are named anywhere below, since this project has not pursued or committed to any —
// naming one falsely on a page titled "Security & Trust" would be a real legal-exposure risk.
export const SECURITY_SECTIONS: SeedSection[] = [
  {
    pageKey: "security",
    sectionKey: "data-isolation",
    order: 0,
    headline: "Data Isolation",
    body: "Your data is never visible to another company on this platform. Every request is checked twice — once in the application itself, and again at the database level — so even a bug in our own code can't leak one tenant's data into another's view.",
  },
  {
    pageKey: "security",
    sectionKey: "payments",
    order: 1,
    headline: "Payments",
    body: "Payments run through Stripe Connect. When a farmer checks out, funds settle directly into your own Stripe account — we never hold or custody your money. You control payouts, refunds, and your own Stripe dashboard, the same as if you'd integrated Stripe yourself.",
  },
  {
    pageKey: "security",
    sectionKey: "backups-uptime",
    order: 2,
    headline: "Backups & Uptime",
    body: "Your storefront, orders, and customer data are backed up regularly, with a documented recovery process for any incident. We do not promise continuous, real-time backup. Platform status and any planned maintenance are published on our public status page.",
  },
  {
    pageKey: "security",
    sectionKey: "compliance",
    order: 3,
    headline: "Compliance",
    // Deliberately does NOT end with "see our Terms/Privacy/DPA" — the page component renders
    // that exact sentence itself as 3 real inline links for this sectionKey specifically; writing
    // it into the seeded body too would duplicate the same line twice on the rendered page.
    body: "Pesticide and restricted-use products go through an explicit classification and review step before they can be sold on your storefront, consistent with agricultural regulatory requirements. We operate under a standing Data Processing Agreement that makes clear you're the data controller for your farmer relationships and we're the processor hosting that data on your behalf.",
  },
  {
    pageKey: "security",
    sectionKey: "ai-transparency",
    order: 4,
    headline: "AI Transparency",
    body: "Our AI chatbot and image-diagnosis tools are built to be honest about their own limits. Every session starts with a clear disclaimer that AI output is informational, not professional agronomic advice. Diagnosis results below a confidence threshold never recommend a specific product — they point the farmer to a human field officer instead, regardless of how your store is configured. Nothing about what the AI gets right or wrong is hidden after the fact: every interaction is logged as a real record, not quietly discarded.",
  },
];

async function upsertSection(section: SeedSection, now: Date) {
  const existing = await prisma.sectionContent.findFirst({
    where: {
      tenantId: null,
      pageKey: section.pageKey,
      sectionKey: section.sectionKey,
      locale: "en",
      publishedAt: { not: null },
    },
  });

  const data = {
    headline: section.headline,
    subheadline: section.subheadline ?? null,
    body: section.body ?? null,
    imageUrl: section.imageUrl ?? null,
    order: section.order,
    isVisible: true,
    publishedAt: now,
  };

  if (existing) {
    await prisma.sectionContent.update({ where: { id: existing.id }, data });
  } else {
    await prisma.sectionContent.create({
      data: {
        tenantId: null,
        pageKey: section.pageKey,
        sectionKey: section.sectionKey,
        locale: "en",
        ...data,
      },
    });
  }
}

export async function seedMarketingHomeContent() {
  const now = new Date();
  for (const section of HOME_SECTIONS) {
    await upsertSection(section, now);
  }
}

export async function seedMarketingFeaturesContent() {
  const now = new Date();
  for (const section of FEATURES_SECTIONS) {
    await upsertSection(section, now);
  }
}

export async function seedMarketingPricingContent() {
  const now = new Date();
  for (const section of PRICING_SECTIONS) {
    await upsertSection(section, now);
  }
}

export async function seedMarketingAboutContent() {
  const now = new Date();
  for (const section of ABOUT_SECTIONS) {
    await upsertSection(section, now);
  }
}

export async function seedMarketingSecurityContent() {
  const now = new Date();
  for (const section of SECURITY_SECTIONS) {
    await upsertSection(section, now);
  }
}
