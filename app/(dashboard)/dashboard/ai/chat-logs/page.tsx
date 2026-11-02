import { MessageSquareText } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";
import { ChatLogsClient } from "@/components/dashboard/ai/ChatLogsClient";
import { CHAT_LOGS_PATH } from "@/lib/rag/constants";
import { guardAiPage } from "@/lib/rag/route-guard";

// Module 11.1 (SRS 3.11.4) - read-only Chat Log Viewer. Same gate as the documents page.
export default async function AiChatLogsPage() {
  const gate = await guardAiPage(CHAT_LOGS_PATH);
  if (gate.planRequired) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Chat Logs</h1>
        <PlanLockedPreview
          icon={MessageSquareText}
          featureName="Chat Logs"
          requiredPlan="business"
          description="Review what the chatbot told your customers and which documents it relied on."
        />
      </div>
    );
  }
  return (
    <div className="flex min-w-0 max-w-6xl flex-col gap-2">
      <PageHeader
        title="Chat Logs"
        description="What the assistant told customers, and which of your documents each answer used."
        breadcrumbs={[{ label: "AI" }, { label: "Chat logs" }]}
      />
      <ChatLogsClient />
    </div>
  );
}
