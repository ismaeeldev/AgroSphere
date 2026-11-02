import type { Prisma } from "@prisma/client";
import { withPlatformContext } from "@/lib/auth-db";

export type ContentType = "document" | "chat_response" | "case_study";

export interface NewItem {
  tenantId: string;
  contentType: ContentType;
  status: "pending_review" | "flagged";
  reason: string;
  score: number;
  documentId?: string;
  chatMessageId?: string;
  caseStudyId?: string;
  contentSnapshot?: string | null;
}

export async function createModerationItemTx(tx: Prisma.TransactionClient, item: NewItem): Promise<boolean> {
  const res = await tx.moderationItem.createMany({
    data: [
      {
        tenantId: item.tenantId,
        contentType: item.contentType,
        status: item.status,
        reason: item.reason.slice(0, 500),
        score: Math.min(1, Math.max(0, item.score)),
        documentId: item.documentId ?? null,
        chatMessageId: item.chatMessageId ?? null,
        caseStudyId: item.caseStudyId ?? null,
        contentSnapshot: item.contentSnapshot ? item.contentSnapshot.slice(0, 20_000) : null,
      },
    ],
    skipDuplicates: true, // unique(documentId) / unique(chatMessageId): a retry never creates a second record
  });
  return res.count === 1;
}

export async function createModerationItem(item: NewItem): Promise<boolean> {
  return withPlatformContext((tx) => createModerationItemTx(tx, item));
}

