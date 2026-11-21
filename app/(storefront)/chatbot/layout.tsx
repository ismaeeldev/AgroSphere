import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { getStorefrontChatbot } from "@/lib/ai/chat/storefront-gate";
import { resolveStorefrontTenant } from "@/lib/storefront/resolve-tenant";

// Module 11.2 - the /chatbot gate lives in the LAYOUT, not only in page.tsx. A page that sits behind loading.tsx is
// rendered inside a Suspense boundary, so by the time its redirect("/") ran the response was already committed as
// 200 + the loading skeleton + a meta-refresh (a client-side redirect flash, which the spec forbids). A layout renders
// outside that boundary, so the same redirect here is a genuine HTTP 307 before any chat markup or client code ships.
// Both gates, AND'd (Tenant.chatbotEnabled + Business plan, plan re-read fresh); anything else -> "/".
export default async function ChatbotLayout({ children }: { children: ReactNode }) {
  const resolved = await resolveStorefrontTenant();
  if (resolved.kind !== "active") redirect("/");
  const chatbot = await getStorefrontChatbot(resolved.tenant, { freshPlanCheck: true });
  if (!chatbot.live) redirect("/");
  return children;
}
