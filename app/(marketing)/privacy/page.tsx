import type { Metadata } from "next";
import { withSeo } from "@/lib/seo/marketing-meta";
import { prisma } from "@/lib/prisma";
import { cachedRead } from "@/lib/marketing-cache";
import { LegalDocumentView } from "@/components/marketing/LegalDocumentView";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { FileText } from "lucide-react";

async function getLatestPublished(type: "privacy") {
  try {
    return await cachedRead(`legal:${type}`, () => prisma.legalDocument.findFirst({
      where: { type, publishedAt: { not: null } },
      orderBy: { version: "desc" },
    }));
  } catch (err) {
    // A DB timeout must never fail the (pre)render or show an error page: render the page's "not available yet" state instead.
    console.warn(`[legal] privacy read failed, showing the not-available state: ${err instanceof Error ? err.message : "unknown error"}`);
    return null;
  }
}

export const metadata: Metadata = withSeo("/privacy", {
  title: "Privacy Policy",
  description: "How AgroSphere collects, uses and protects personal data.",
});

export default async function PrivacyPage() {
  const doc = await getLatestPublished("privacy");

  if (!doc) {
    return (
      <Container className="pb-24 pt-32">
        <EmptyState icon={FileText} titleAs="h1" title="Privacy Policy is not available yet" description="This document has not been published. Please check back soon, or contact us if you need a copy." action={{ label: "Contact us", href: "/contact" }} />
      </Container>
    );
  }

  return (
    <LegalDocumentView
      title="Privacy Policy"
      version={doc.version}
      effectiveDate={doc.effectiveDate}
      content={doc.content}
    />
  );
}
