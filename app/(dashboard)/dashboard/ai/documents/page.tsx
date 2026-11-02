import { FileText } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";
import { DocumentsClient } from "@/components/dashboard/ai/DocumentsClient";
import { DOCUMENTS_PATH } from "@/lib/rag/constants";
import { guardAiPage } from "@/lib/rag/route-guard";

// Module 11.1 (SRS 3.11.1/3.11.3) - AI knowledge-base documents. tenant_owner / tenant_admin on
// Business only; other roles go to /dashboard/403, lower plans see the locked preview.
export default async function AiDocumentsPage() {
  const gate = await guardAiPage(DOCUMENTS_PATH);
  if (gate.planRequired) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">AI Documents</h1>
        <PlanLockedPreview
          icon={FileText}
          featureName="AI Documents"
          requiredPlan="business"
          description="Upload your own policies and product guides so the chatbot answers from your content."
        />
      </div>
    );
  }
  return (
    <div className="flex min-w-0 max-w-5xl flex-col gap-2">
      <PageHeader
        title="AI Documents"
        description="Documents the chatbot can use to answer customer questions. Files are stored privately."
        breadcrumbs={[{ label: "AI" }, { label: "Documents" }]}
      />
      <DocumentsClient />
    </div>
  );
}
