import { NextResponse, type NextRequest } from "next/server";
import { withCsrfCheck, tenantSubdomainFromRequest } from "@/lib/csrf";
import { prisma } from "@/lib/prisma";
import { withTenantContext } from "@/lib/auth-db";
import { AUDIT_ACTIONS } from "@/lib/audit-actions";
import { invalidateTenantCache } from "@/lib/tenant-cache";
import { guardChatSettingsRoute } from "@/lib/ai/chat/dashboard-guard";
import { parsePersonaInput, scanPersonaText } from "@/lib/ai/chat/persona";

// Module 11.2 (SRS 3.11.5 / 3.11.6) - GET/PUT the chatbot toggle + persona. tenant_owner / tenant_admin,
// Business plan. Server-authoritative: 2000-char cap and classifyContent(.., "system_prompt") are enforced
// HERE regardless of what the client counter did. The standard disclaimer is not a stored field at all, so
// no payload can remove it (lib/ai/chat/prompt.ts always emits it).

const noStore = { "Cache-Control": "no-store" };

function err(status: number, error: string, message: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error, message, retryable: false, ...extra }, { status, headers: noStore });
}

export async function GET(req: NextRequest) {
  const guard = await guardChatSettingsRoute(req);
  if (!guard.ok) return guard.response;
  const t = await prisma.tenant.findUnique({
    where: { id: guard.tenantId },
    select: { chatbotEnabled: true, chatAssistantName: true, chatTone: true, chatSystemPromptPrefix: true },
  });
  return NextResponse.json({ ...t }, { headers: noStore });
}

async function putHandler(req: NextRequest) {
  const guard = await guardChatSettingsRoute(req);
  if (!guard.ok) return guard.response;

  const parsed = parsePersonaInput(await req.json().catch(() => null));
  if (!parsed.ok) return err(400, "validation_error", parsed.message, { field: parsed.field });

  const scan = await scanPersonaText(parsed.data);
  if (!scan.ok) return err(422, "content_flagged", scan.message, { field: scan.field });

  const updated = await prisma.tenant.update({
    where: { id: guard.tenantId },
    data: parsed.data,
    select: { subdomain: true },
  });
  await withTenantContext(guard.tenantId, (tx) =>
    tx.auditLog.create({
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
        },
      },
    }),
  );
  // The Storefront gate (layout widget, /chatbot, /api/chat) reads Tenant.chatbotEnabled via the cached tenant.
  await invalidateTenantCache(updated.subdomain);
  return NextResponse.json(parsed.data, { headers: noStore });
}

export const PUT = withCsrfCheck(tenantSubdomainFromRequest, putHandler);
