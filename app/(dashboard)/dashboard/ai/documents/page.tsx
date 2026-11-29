import { FileText } from "lucide-react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";
import { DocumentsClient } from "@/components/dashboard/ai/DocumentsClient";
import { DOCUMENTS_PATH } from "@/lib/rag/constants";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { guardAiPage } from "@/lib/rag/route-guard";

// Module 11.1 (SRS 3.11.1/3.11.3) - AI knowledge-base documents. tenant_owner / tenant_admin on
// Business only; other roles go to /dashboard/403, lower plans see the locked preview.
export default async function AiDocumentsPage() {
  const gate = await guardAiPage(DOCUMENTS_PATH);
  if (gate.planRequired) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="AI documents" breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "AI documents" }]} />
        <PlanLockedPreview
          icon={FileText}
          featureName="AI documents"
          requiredPlan="business"
          description="Upload your own policies and product guides so the chatbot answers from your content."
        />
      </div>
    );
  }
  const timeZone = await getTenantTimezone(gate.tenantId);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="AI documents"
        description="Documents the chatbot can use to answer customer questions. Files are stored privately."
      />
      <DocumentsClient timeZone={timeZone} />
    </div>
  );
}

export const metadata = { title: "AI documents | AgroSphere" };
