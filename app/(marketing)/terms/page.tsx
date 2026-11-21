import type { Metadata } from "next";
import { withSeo } from "@/lib/seo/marketing-meta";
import { prisma } from "@/lib/prisma";
import { cachedRead } from "@/lib/marketing-cache";
import { LegalDocumentView } from "@/components/marketing/LegalDocumentView";
import { Container } from "@/components/shared/Container";
import { EmptyState } from "@/components/shared/EmptyState";
import { FileText } from "lucide-react";

async function getLatestPublished(type: "terms") {
  try {
    return await cachedRead(`legal:${type}`, () => prisma.legalDocument.findFirst({
      where: { type, publishedAt: { not: null } },
      orderBy: { version: "desc" },
    }));
  } catch (err) {
    // A DB timeout must never fail the (pre)render or show an error page: render the page's "not available yet" state instead.
    console.warn(`[legal] terms read failed, showing the not-available state: ${err instanceof Error ? err.message : "unknown error"}`);
    return null;
  }
}

export const metadata: Metadata = withSeo("/terms", {
  title: "Terms of Service",
  description: "The terms that govern use of the AgroSphere platform.",
});

export default async function TermsPage() {
  const doc = await getLatestPublished("terms");

  if (!doc) {
    return (
      <Container className="pb-24 pt-32">
        <EmptyState icon={FileText} titleAs="h1" title="Terms of Service is not available yet" description="This document has not been published. Please check back soon, or contact us if you need a copy." action={{ label: "Contact us", href: "/contact" }} />
      </Container>
    );
  }

  return (
    <LegalDocumentView
      title="Terms of Service"
      version={doc.version}
      effectiveDate={doc.effectiveDate}
      content={doc.content}
    />
  );
}
