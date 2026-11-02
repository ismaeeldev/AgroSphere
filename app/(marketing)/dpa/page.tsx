import { prisma } from "@/lib/prisma";
import { LegalDocumentView } from "@/components/marketing/LegalDocumentView";
import { EmptyState } from "@/components/shared/EmptyState";
import { FileText } from "lucide-react";

async function getLatestPublished(type: "dpa") {
  return prisma.legalDocument.findFirst({
    where: { type, publishedAt: { not: null } },
    orderBy: { version: "desc" },
  });
}

export default async function DpaPage() {
  const doc = await getLatestPublished("dpa");

  if (!doc) {
    return <EmptyState icon={FileText} title="Data Processing Agreement is not yet available" />;
  }

  return (
    <LegalDocumentView
      title="Data Processing Agreement"
      version={doc.version}
      effectiveDate={doc.effectiveDate}
      content={doc.content}
    />
  );
}
