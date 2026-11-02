import { randomUUID } from "crypto";
import { withTenantContext } from "@/lib/auth-db";
import { HISTORY_TURNS } from "./constants";
import type { LlmMessage } from "./llm";
import type { Persona } from "./prompt";

// All ChatSession/ChatMessage access, always through withTenantContext (RLS) and ALWAYS filtered by the
// requester's identity: a logged-in customer is matched on userId, a guest on anonymousId - never both,
// never merged (Module 7.4's documented exception: guest history does NOT follow the guest into an account;
// a new account simply has no sessions with its userId, by construction).

export type ChatIdentity = { kind: "user"; value: string } | { kind: "anonymous"; value: string };

export function identityWhere(identity: ChatIdentity): { userId: string } | { anonymousId: string } {
  return identity.kind === "user" ? { userId: identity.value } : { anonymousId: identity.value };
}

export interface SessionRef {
  id: string;
  sessionId: string;
  disclaimerAcknowledgedAt: Date | null;
}

export interface ChatStore {
  findSession(tenantId: string, sessionId: string, identity: ChatIdentity): Promise<SessionRef | null>;
  loadPersona(tenantId: string): Promise<Persona>;
  loadHistory(tenantId: string, chatSessionId: string): Promise<LlmMessage[]>;
  saveTurn(
    tenantId: string,
    chatSessionId: string,
    userText: string,
    assistantText: string,
    sourceChunkIds: string[],
  ): Promise<string | void>; // resolves to the assistant ChatMessage id (Module 11.4 anomaly check)
}

export const dbChatStore: ChatStore = {
  findSession(tenantId, sessionId, identity) {
    return withTenantContext(tenantId, (tx) =>
      tx.chatSession.findFirst({
        where: { tenantId, sessionId, ...identityWhere(identity) },
        select: { id: true, sessionId: true, disclaimerAcknowledgedAt: true },
      }),
    );
  },

  async loadPersona(tenantId) {
    // Tenant has no RLS policy (it is the isolation root); read by primary key.
    const { prisma } = await import("@/lib/prisma");
    const t = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { chatAssistantName: true, chatTone: true, chatSystemPromptPrefix: true },
    });
    return { assistantName: t?.chatAssistantName, tone: t?.chatTone, prefix: t?.chatSystemPromptPrefix };
  },

  async loadHistory(tenantId, chatSessionId) {
    const rows = await withTenantContext(tenantId, (tx) =>
      tx.chatMessage.findMany({
        where: { chatSessionId },
        orderBy: { createdAt: "desc" },
        take: HISTORY_TURNS,
        select: { role: true, content: true },
      }),
    );
    return rows.reverse().map((r) => ({ role: r.role, content: r.content }));
  },

  async saveTurn(tenantId, chatSessionId, userText, assistantText, sourceChunkIds) {
    return withTenantContext(tenantId, async (tx) => {
      const now = Date.now();
      await tx.chatMessage.create({
        data: { chatSessionId, role: "user", content: userText, sourceChunkIds: [], createdAt: new Date(now) },
      });
      const assistant = await tx.chatMessage.create({
        data: { chatSessionId, role: "assistant", content: assistantText, sourceChunkIds, createdAt: new Date(now + 1) },
        select: { id: true },
      });
      return assistant.id;
    });
  },
};

/** Latest session for this identity on this tenant, with its disclaimer state (used on widget open). */
export async function getLatestSession(tenantId: string, identity: ChatIdentity): Promise<SessionRef | null> {
  return withTenantContext(tenantId, (tx) =>
    tx.chatSession.findFirst({
      where: { tenantId, ...identityWhere(identity) },
      orderBy: { createdAt: "desc" },
      select: { id: true, sessionId: true, disclaimerAcknowledgedAt: true },
    }),
  );
}

/**
 * Records the disclaimer acknowledgment. Reuses the identity's latest session when it exists (the
 * acknowledgment persists for that guest/customer), otherwise creates a new ChatSession row with
 * disclaimerAcknowledgedAt set. Idempotent.
 */
export async function acknowledgeDisclaimer(tenantId: string, identity: ChatIdentity): Promise<SessionRef> {
  const existing = await getLatestSession(tenantId, identity);
  if (existing?.disclaimerAcknowledgedAt) return existing;
  if (existing) {
    return withTenantContext(tenantId, (tx) =>
      tx.chatSession.update({
        where: { id: existing.id },
        data: { disclaimerAcknowledgedAt: new Date() },
        select: { id: true, sessionId: true, disclaimerAcknowledgedAt: true },
      }),
    );
  }
  return withTenantContext(tenantId, (tx) =>
    tx.chatSession.create({
      data: { tenantId, sessionId: randomUUID(), disclaimerAcknowledgedAt: new Date(), ...identityWhere(identity) },
      select: { id: true, sessionId: true, disclaimerAcknowledgedAt: true },
    }),
  );
}

/** Last messages of a session for restoring the transcript on reload (role + text only). */
export async function loadRecentMessages(
  tenantId: string,
  chatSessionRowId: string,
  take = 20,
): Promise<Array<{ role: "user" | "assistant"; content: string }>> {
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.chatMessage.findMany({
      where: { chatSessionId: chatSessionRowId },
      orderBy: { createdAt: "desc" },
      take,
      select: { role: true, content: true },
    }),
  );
  return rows.reverse();
}
