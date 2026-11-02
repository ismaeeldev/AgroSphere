import { prisma } from "@/lib/prisma";
import { requirePlan } from "@/lib/guards/require-plan";
import { isChatbotLive } from "./gate";
import type { CachedTenant } from "@/lib/tenant-cache";

// Server-only decision for the Storefront: widget in layout, and /chatbot's redirect. BOTH gates, AND'd:
// Tenant.chatbotEnabled (toggle) and the Business plan. Evaluated on the server so a failing gate means the
// widget (markup and JS) is never part of the response.
export async function getStorefrontChatbot(
  tenant: CachedTenant,
  opts: { freshPlanCheck?: boolean } = {},
): Promise<{ live: false } | { live: true; assistantName: string | null }> {
  if (!isChatbotLive(tenant)) return { live: false };
  // /chatbot re-reads the plan fresh (guards' requirePlan) instead of trusting the cached tenant alone.
  if (opts.freshPlanCheck && !(await requirePlan(tenant.tenantId, "business"))) return { live: false };
  try {
    const t = await prisma.tenant.findUnique({ where: { id: tenant.tenantId }, select: { chatAssistantName: true } });
    return { live: true, assistantName: t?.chatAssistantName ?? null };
  } catch (err) {
    console.error("[chatbot] persona read failed; using default name", err);
    return { live: true, assistantName: null };
  }
}
