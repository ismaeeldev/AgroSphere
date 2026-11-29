import { NextResponse, type NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { invalidateTenantCache } from "@/lib/tenant-cache";
import { guardChatSettingsRoute } from "@/lib/ai/chat/dashboard-guard";
import { parsePersonaInput, scanPersonaText } from "@/lib/ai/chat/persona";
import { withErrorHandling } from "@/lib/with-error-handling";
import { getAgentMonthlyUsage } from "@/lib/ai/tools/usage";
import { dailyCapFor } from "@/lib/ai/cost-budget";
import { expireChatPersonaCache } from "@/lib/ai/chat/storefront-gate";

// Module 11.2 (SRS 3.11.5 / 3.11.6) - GET/PUT the chatbot toggle + persona. tenant_owner / tenant_admin,
// Business plan. Server-authoritative: 2000-char cap and classifyContent(.., "system_prompt") are enforced
// HERE regardless of what the client counter did. The standard disclaimer is not a stored field at all, so
// no payload can remove it (lib/ai/chat/prompt.ts always emits it).

const noStore = { "Cache-Control": "no-store" };

function err(status: number, error: string, message: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status, headers: noStore });
}

async function GETImpl(req: NextRequest) {
  const guard = await guardChatSettingsRoute(req);
  if (!guard.ok) return guard.response;
  const t = await prisma.tenant.findUnique({
    where: { id: guard.tenantId },
    select: {
      chatbotEnabled: true,
      chatAssistantName: true,
      chatTone: true,
      chatSystemPromptPrefix: true,
      chatAgentEnabled: true,
      chatAgentToolsDisabled: true,
      diagnosisFollowupEnabled: true,
      diagnosisEnabled: true,
      plan: true,
    },
  });
  // RAG-2: month-to-date cost of the smart assistant (best effort: the settings must load even if this read fails).
  const usage = await getAgentMonthlyUsage(guard.tenantId).catch(() => null);
  const { plan, ...rest } = t ?? { plan: "business" };
  return NextResponse.json({ ...rest, agentUsage: usage, dailyCapUsd: dailyCapFor(plan, "openai") }, { headers: noStore });
}

async function putHandler(req: NextRequest) {
  const guard = await guardChatSettingsRoute(req);
  if (!guard.ok) return guard.response;

  const parsed = parsePersonaInput(await req.json().catch(() => null));
  if (!parsed.ok) return err(400, "validation_error", parsed.message, { field: parsed.field });

  // Only re-scan text that actually changed: an unchanged persona was already vetted, and a moderation outage
  // must never stop the owner from flipping the chatbot off (or saving the toggle/tone).
  const current = await prisma.tenant.findUnique({
    where: { id: guard.tenantId },
    select: { chatAssistantName: true, chatSystemPromptPrefix: true, chatAgentEnabled: true, chatAgentToolsDisabled: true, diagnosisFollowupEnabled: true },
  });
  const scan = await scanPersonaText({
    ...parsed.data,
    chatAssistantName: parsed.data.chatAssistantName === (current?.chatAssistantName ?? null) ? null : parsed.data.chatAssistantName,
    chatSystemPromptPrefix:
      parsed.data.chatSystemPromptPrefix === (current?.chatSystemPromptPrefix ?? null) ? null : parsed.data.chatSystemPromptPrefix,
  });
  if (!scan.ok) {
    if (scan.unavailable) return err(503, "scan_unavailable", scan.message, { field: scan.field, retryable: true });
    return err(422, "content_flagged", scan.message, { field: scan.field });
  }

  const agentChanged =
    (parsed.data.chatAgentEnabled !== undefined && parsed.data.chatAgentEnabled !== (current?.chatAgentEnabled ?? false)) ||
    (parsed.data.chatAgentToolsDisabled !== undefined &&
      [...parsed.data.chatAgentToolsDisabled].sort().join(",") !== [...(current?.chatAgentToolsDisabled ?? [])].sort().join(","));
  // F-3029: the update and its audit rows commit in ONE transaction, so a failed audit write can never leave a silent change.
  const updated = await withTenantContext(guard.tenantId, async (tx) => {
    const u = await tx.tenant.update({
      where: { id: guard.tenantId },
      data: parsed.data,
      select: { subdomain: true },
    });
    if (agentChanged) {
      await tx.auditLog.create({
        data: {
          actorUserId: guard.actor.id,
          actorNameSnapshot: guard.actor.nameSnapshot,
          tenantId: guard.tenantId,
          action: AUDIT_ACTIONS.CHATBOT_AGENT_SETTINGS_UPDATED,
          targetType: "Tenant",
          targetId: guard.tenantId,
          metadata: {
            smartAssistantEnabled: parsed.data.chatAgentEnabled ?? current?.chatAgentEnabled ?? false,
            toolsOff: parsed.data.chatAgentToolsDisabled ?? current?.chatAgentToolsDisabled ?? [],
          },
        },
      });
    }
    await tx.auditLog.create({
      data: {
        actorUserId: guard.actor.id,
        actorNameSnapshot: guard.actor.nameSnapshot,
        tenantId: guard.tenantId,
        action: AUDIT_ACTIONS.CHATBOT_SETTINGS_UPDATED,
        targetType: "Tenant",
        targetId: guard.tenantId,
        metadata: {
          chatbotEnabled: parsed.data.chatbotEnabled,
          tone: parsed.data.chatTone,
          hasPrefix: !!parsed.data.chatSystemPromptPrefix,
          ...(parsed.data.diagnosisFollowupEnabled !== undefined && parsed.data.diagnosisFollowupEnabled !== (current?.diagnosisFollowupEnabled ?? false) ? { diagnosisFollowupEnabled: parsed.data.diagnosisFollowupEnabled } : {}),
        },
      },
    });
    return u;
  });
  expireChatPersonaCache(guard.tenantId);
  // The Storefront gate (layout widget, /chatbot, /api/chat) reads Tenant.chatbotEnabled via the cached tenant.
  await invalidateTenantCache(updated.subdomain);
  return NextResponse.json(parsed.data, { headers: noStore });
}

export const PUT = withErrorHandling(withCsrfCheck(tenantSubdomainFromRequest, putHandler));

export const GET = withErrorHandling(GETImpl);
