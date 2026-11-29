import { revalidateTag, unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requirePlan } from "@/lib/guards/require-plan";
import { isChatbotLive } from "./gate";
import type { CachedTenant } from "@/lib/tenant-cache";

// Server-only decision for the Storefront: widget in layout, and /chatbot's redirect. BOTH gates, AND'd:
// Tenant.chatbotEnabled (toggle) and the Business plan. Evaluated on the server so a failing gate means the
// widget (markup and JS) is never part of the response.
/** Cache tag for ONE tenant's assistant name (never shared across tenants: the tenant id is in both the key and the tag). */
export const chatPersonaCacheTag = (tenantId: string) => `chat-persona:${tenantId}`;

/** Expire the cached assistant name after the owner saves the persona (never throws outside the Next runtime). */
export function expireChatPersonaCache(tenantId: string): void {
  try {
    revalidateTag(chatPersonaCacheTag(tenantId), { expire: 0 });
  } catch {
    /* outside a Next request (tests/scripts): the 60 s revalidate covers it */
  }
}

// SF1 perf: this read ran on EVERY storefront request (about 300 ms). Cached per tenant, 60 s safety revalidate + tag expiry on save.
// F-2704: the store name is read with the assistant name, so the widget and /chatbot name the store, not the platform.
const readPersonaIdentity = (tenantId: string) =>
  unstable_cache(
    async () => {
      const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, chatAssistantName: true } });
      return { assistantName: t?.chatAssistantName ?? null, storeName: t?.name?.trim() || null };
    },
    ["chat-persona-identity", tenantId],
    { tags: [chatPersonaCacheTag(tenantId)], revalidate: 60 },
  )();

export async function getStorefrontChatbot(
  tenant: CachedTenant,
  opts: { freshPlanCheck?: boolean } = {},
): Promise<{ live: false } | { live: true; assistantName: string | null; storeName: string | null }> {
  if (!isChatbotLive(tenant)) return { live: false };
  // /chatbot re-reads the plan fresh (guards' requirePlan) instead of trusting the cached tenant alone.
  if (opts.freshPlanCheck && !(await requirePlan(tenant.tenantId, "business"))) return { live: false };
  try {
    const identity = await readPersonaIdentity(tenant.tenantId);
    return { live: true, assistantName: identity.assistantName, storeName: identity.storeName };
  } catch (err) {
    console.error("[chatbot] persona read failed; using default name", err);
    return { live: true, assistantName: null, storeName: null };
  }
}
