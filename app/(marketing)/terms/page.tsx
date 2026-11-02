import { prisma } from "@/lib/prisma";
import { LegalDocumentView } from "@/components/marketing/LegalDocumentView";
import { EmptyState } from "@/components/shared/EmptyState";
import { FileText } from "lucide-react";

async function getLatestPublished(type: "terms") {
  return prisma.legalDocument.findFirst({
    where: { type, publishedAt: { not: null } },
    orderBy: { version: "desc" },
  });
}

export default async function TermsPage() {
  const doc = await getLatestPublished("terms");

  if (!doc) {
    return <EmptyState icon={FileText} title="Terms of Service is not yet available" />;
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
