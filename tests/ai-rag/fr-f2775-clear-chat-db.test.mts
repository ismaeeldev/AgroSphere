// F-2775: "Clear conversation" removes only this visitor's messages in this tenant (real database, one throwaway tenant).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTenant, purgeTenant } from "../helpers/r12i.mts";

test("clear conversation removes this visitor's messages only", async () => {
  const tenantId = await createTenant("f2775clr", "business", "F2775 Clear Chat");
  try {
    const { withTenantContext } = await import("../../lib/auth-db");
    const { clearConversation } = await import("../../lib/ai/chat/store");
    const { prisma } = await import("../../lib/prisma");
    const ids = await withTenantContext(tenantId, async (tx) => {
      const mine = await tx.chatSession.create({ data: { tenantId, anonymousId: "visitor-a", sessionId: "sa", disclaimerAcknowledgedAt: new Date() } });
      const theirs = await tx.chatSession.create({ data: { tenantId, anonymousId: "visitor-b", sessionId: "sb", disclaimerAcknowledgedAt: new Date() } });
      await tx.chatMessage.createMany({
        data: [
          { chatSessionId: mine.id, role: "user", content: "q1", sourceChunkIds: [] },
          { chatSessionId: mine.id, role: "assistant", content: "a1", sourceChunkIds: [] },
          { chatSessionId: theirs.id, role: "user", content: "keep me", sourceChunkIds: [] },
        ],
      });
      return { mine: mine.id, theirs: theirs.id };
    });
    const removed = await clearConversation(tenantId, { kind: "anonymous", value: "visitor-a" });
    assert.equal(removed, 2);
    const left = await withTenantContext(tenantId, (tx) => Promise.all([
      tx.chatMessage.count({ where: { chatSessionId: ids.mine } }),
      tx.chatMessage.count({ where: { chatSessionId: ids.theirs } }),
      tx.chatSession.count({ where: { id: ids.mine } }),
    ]));
    assert.deepEqual(left, [0, 1, 1]);
    void prisma;
  } finally {
    await purgeTenant(tenantId);
  }
});
