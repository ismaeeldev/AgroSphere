import { Bot } from "lucide-react";
import { guardChatSettingsPage } from "@/lib/ai/chat/dashboard-guard";
import { ChatSettingsClient } from "@/components/dashboard/ai/ChatSettingsClient";
import { PlanLockedPreview } from "@/components/dashboard/PlanLockedPreview";

// Module 11.2 (SRS 3.11.5 / 3.11.6) - AI chatbot toggle + persona. tenant_owner / tenant_admin only
// (other roles -> /dashboard/403); Business plan minimum (lower plans -> locked preview). The API route
// re-runs the same guard independently.
export default async function ChatbotSettingsPage() {
  const guard = await guardChatSettingsPage();
  if (guard.locked) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">AI chatbot</h1>
        <PlanLockedPreview
          icon={Bot}
          featureName="The AI chatbot"
          requiredPlan="business"
          description="Answer farmers' questions from your own product documents, right on your storefront."
        />
      </div>
    );
  }
  return <ChatSettingsClient />;
}
