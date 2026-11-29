import { MessageSquareText } from "lucide-react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";
import { ChatLogsClient } from "@/components/dashboard/ai/ChatLogsClient";
import { CHAT_LOGS_PATH } from "@/lib/rag/constants";
import { getTenantTimezone } from "@/lib/tenant-timezone";
import { guardAiPage } from "@/lib/rag/route-guard";

// Module 11.1 (SRS 3.11.4) - read-only Chat Log Viewer. Same gate as the documents page.
export default async function AiChatLogsPage() {
  const gate = await guardAiPage(CHAT_LOGS_PATH);
  if (gate.planRequired) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="Chat logs" breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Chat logs" }]} />
        <PlanLockedPreview
          icon={MessageSquareText}
          featureName="Chat logs"
          requiredPlan="business"
          description="Review what the chatbot told your customers and which documents it relied on."
        />
      </div>
    );
  }
  const timeZone = await getTenantTimezone(gate.tenantId);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title="Chat logs"
        description="What the assistant told customers, and which of your documents each answer used."
      />
      <ChatLogsClient timeZone={timeZone} />
    </div>
  );
}

export const metadata = { title: "AI chat logs | AgroSphere" };
