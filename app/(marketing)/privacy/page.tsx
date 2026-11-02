import { prisma } from "@/lib/prisma";
import { LegalDocumentView } from "@/components/marketing/LegalDocumentView";
import { EmptyState } from "@/components/shared/EmptyState";
import { FileText } from "lucide-react";

async function getLatestPublished(type: "privacy") {
  return prisma.legalDocument.findFirst({
    where: { type, publishedAt: { not: null } },
    orderBy: { version: "desc" },
  });
}

export default async function PrivacyPage() {
  const doc = await getLatestPublished("privacy");

  if (!doc) {
    return <EmptyState icon={FileText} title="Privacy Policy is not yet available" />;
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
