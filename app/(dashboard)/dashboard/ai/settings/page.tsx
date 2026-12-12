import { PageHeader } from "@/components/dashboard/PageHeader";
import { Bot } from "lucide-react";
import { guardChatSettingsPage } from "@/lib/ai/chat/dashboard-guard";
import { ChatSettingsClient } from "@/components/dashboard/ai/ChatSettingsClient";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";
import { AiKeysSection } from "@/components/dashboard/ai/AiKeysSection";

// Module 11.2 (SRS 3.11.5 / 3.11.6) - AI chatbot toggle + persona. tenant_owner / tenant_admin only
// (other roles -> /dashboard/403); Business plan minimum (lower plans -> locked preview). The API route
// re-runs the same guard independently.
export default async function ChatbotSettingsPage() {
  const guard = await guardChatSettingsPage();
  if (guard.locked) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="AI chatbot" breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "AI chatbot" }]} />
        <PlanLockedPreview
          icon={Bot}
          featureName="The AI chatbot"
          requiredPlan="business"
          description="Answer farmers' questions from your own product documents, right on your storefront."
        />
      </div>
    );
  }
  // AI BYOK sections (keys, model, limits, usage, backup provider) follow the chatbot settings on the same page.
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <ChatSettingsClient />
      <div className="w-full max-w-3xl"><AiKeysSection /></div>
    </div>
  );
}

export const metadata = { title: "AI settings | AgroSphere" };
