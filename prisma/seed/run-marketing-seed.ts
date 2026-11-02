// Usage: npm run seed:marketing
import {
  seedMarketingHomeContent,
  seedMarketingFeaturesContent,
  seedMarketingPricingContent,
  seedMarketingAboutContent,
  seedMarketingSecurityContent,
} from "./marketing-content";
import { seedLegalDocuments } from "./legal-documents";
import { prisma } from "../../lib/prisma";

async function main() {
  console.log("Seeding Marketing Site Home page content...");
  await seedMarketingHomeContent();
  console.log("Done. 4 Home sections seeded (hero, how-it-works, trust, pricing-teaser).");

  console.log("Seeding Marketing Site Features page content...");
  await seedMarketingFeaturesContent();
  console.log(
    "Done. 5 Features sections seeded (storefront-theming, product-order-finance, field-officer-network, rag-chatbot, image-diagnosis)."
  );

  console.log("Seeding Marketing Site Pricing FAQ content...");
  await seedMarketingPricingContent();
  console.log("Done. 3 Pricing FAQ sections seeded (payments, downgrade, contract).");

  console.log("Seeding Marketing Site About page content...");
  await seedMarketingAboutContent();
  console.log("Done. 3 About sections seeded (origin, platform, trust).");

  console.log("Seeding Marketing Site Security & Trust page content...");
  await seedMarketingSecurityContent();
  console.log(
    "Done. 5 Security sections seeded (data-isolation, payments, backups-uptime, compliance, ai-transparency)."
  );

  console.log("Seeding Legal Document placeholders (terms, privacy, dpa)...");
  await seedLegalDocuments();
  console.log("Done. 3 Legal Document placeholders seeded at version 1.");
}

main()
  .catch((e) => {
    console.error("Seed failed:", e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
