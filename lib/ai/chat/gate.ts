import type { PlanTier, TenantStatus } from "@prisma/client";
import type { ChatIdentity } from "./store";

/** The single server-side "is the chatbot live for this tenant?" decision (layout, /chatbot page, API routes). */
export function isChatbotLive(t: { status: TenantStatus; plan: PlanTier; chatbotEnabled: boolean; isDeleted: boolean }): boolean {
  return t.status === "active" && !t.isDeleted && t.plan === "business" && t.chatbotEnabled === true;
}

/** Identity rule (SRS 5.6a): userId when a logged-in customer, otherwise the guest's anonymousId. */
export function resolveIdentity(customerId: string | null | undefined, anonymousId: string): ChatIdentity {
  return customerId ? { kind: "user", value: customerId } : { kind: "anonymous", value: anonymousId };
}
