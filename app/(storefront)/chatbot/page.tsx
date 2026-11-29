import { redirect } from "next/navigation";
import { ChatPanel } from "@/components/storefront/chatbot/ChatPanel";
import { getStorefrontChatbot } from "@/lib/ai/chat/storefront-gate";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";

// Module 11.2 - the dedicated chat page: the SAME ChatPanel as the floating widget, `fullPage`. Gated on the
// server BEFORE any client code runs: toggle off or non-Business plan -> redirect("/") (no flash, no
// "coming soon"). /chatbot is public (guests allowed), so there is no role/session dimension to guard.
export default async function ChatbotPage() {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") redirect("/");
  // The fresh plan re-read already ran in ./layout.tsx (the real 307 gate); this is the defence-in-depth + name read.
  const chatbot = await getStorefrontChatbot(resolved.tenant);
  if (!chatbot.live) redirect("/");
  return <ChatPanel fullPage assistantName={chatbot.assistantName} storeName={chatbot.storeName} />;
}
