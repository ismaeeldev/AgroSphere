-- Module 13.4: a flagged chat response must stay reviewable after its chat message/session is deleted (audit integrity).
ALTER TABLE "ModerationItem" DROP CONSTRAINT IF EXISTS "ModerationItem_chatMessageId_fkey";
ALTER TABLE "ModerationItem" ADD CONSTRAINT "ModerationItem_chatMessageId_fkey" FOREIGN KEY ("chatMessageId") REFERENCES "ChatMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
