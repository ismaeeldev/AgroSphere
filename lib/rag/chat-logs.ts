import { withTenantContext } from "@/lib/auth-db";
import { CHAT_LOGS_PAGE_SIZE } from "./constants";

export interface ChatLogRow {
  sessionId: string; // ChatSession.id
  customerName: string | null; // null = guest
  createdAt: string;
  lastMessageAt: string;
  preview: string;
  messageCount: number;
  citedDocuments: { id: string; fileName: string }[];
  removedSourceCount: number; // cited chunks whose document was since deleted
  /** True only when the assistant replied at least once and EVERY reply has an empty sourceChunkIds list. */
  ungrounded: boolean;
  /** Module 11.4: true when a ModerationItem (the SAME record the platform queue shows) flags any assistant reply. */
  anomalyFlagged: boolean;
  /** RAG-2: farmers' thumbs on this conversation's answers, and whether the smart assistant (tools) produced any of them. */
  thumbsUp: number;
  thumbsDown: number;
  smartAnswers: number;
}

export interface ChatLogMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  sources: { id: string; fileName: string }[];
  ungrounded: boolean; // assistant message with an empty citation list
  /** Module 11.4: this reply is flagged by the real-time anomaly check (and not dismissed as a false positive). */
  anomalyFlagged: boolean;
  /** RAG-2 */
  thumbsUp: number;
  thumbsDown: number;
  /** Fixed-list reasons given with thumbs down (values from FEEDBACK_REASONS). */
  reasons: string[];
  /** Tools the smart assistant used for this answer (null = the plain document chatbot answered). */
  tools: string[] | null;
}

/** RAG-2: pulls the tool names out of ChatMessage.agentMeta (defensive: it is JSON). */
function toolsOf(meta: unknown): string[] | null {
  if (!meta || typeof meta !== "object") return null;
  const t = (meta as { tools?: unknown }).tools;
  return Array.isArray(t) ? t.filter((x): x is string => typeof x === "string").slice(0, 8) : [];
}

function countRatings(fb: Array<{ rating: string; reason: string | null }>) {
  return { up: fb.filter((f) => f.rating === "up").length, down: fb.filter((f) => f.rating === "down").length };
}

/** A dismissed item was judged a false positive by platform staff, so the tenant no longer sees it flagged. */
const VISIBLE_FLAG_STATUSES = ["pending_review", "flagged", "acknowledged"] as const;

const PREVIEW_CHARS = 140;

export interface ChatLogsPage {
  logs: ChatLogRow[];
  nextCursor: string | null;
}

/** Keyset pagination on (createdAt desc, id desc); each page is a fixed number of batched queries (no N+1). */
export async function listChatLogs(
  tenantId: string,
  opts: { limit?: number; cursor?: string | null; /** RAG-2: only conversations with at least one thumbs-down. */ feedback?: "down" | null } = {},
): Promise<ChatLogsPage> {
  const limit = Math.max(1, Math.min(opts.limit ?? CHAT_LOGS_PAGE_SIZE, 100));
  const m = /^(\d{4}-[^|]+)\|([\w-]+)$/.exec(opts.cursor ?? "");
  const curAt = m ? new Date(m[1]) : null;
  const cur = m && curAt && !Number.isNaN(curAt.getTime()) ? { at: curAt, id: m[2] } : null;
  return withTenantContext(tenantId, async (tx) => {
    const fetched = await tx.chatSession.findMany({
      where: {
        tenantId,
        // Disclaimer-only sessions (acknowledged, never asked anything) are not conversations: filtering them in
        // SQL keeps every page full and stops "Load more" returning empty pages.
        messages: { some: {} },
        ...(opts.feedback === "down" ? { AND: [{ messages: { some: { feedback: { some: { rating: "down" } } } } }] } : {}),
        ...(cur ? { OR: [{ createdAt: { lt: cur.at } }, { createdAt: cur.at, id: { lt: cur.id } }] } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      select: {
        id: true,
        createdAt: true,
        user: { select: { name: true } },
        // F-3027: message text is not loaded for the list (only the first question, below); counts and flags come from the rows.
        messages: { orderBy: { createdAt: "asc" }, select: { id: true, role: true, sourceChunkIds: true, createdAt: true, agentMeta: true, feedback: { select: { rating: true, reason: true } } } },
      },
    });
    const sessions = fetched.slice(0, limit);
    // F-3027: one query for the first question of each listed session (the preview), instead of every message text.
    const firstQuestions = sessions.length
      ? await tx.chatMessage.findMany({
          where: { chatSessionId: { in: sessions.map((s) => s.id) }, role: "user" },
          orderBy: { createdAt: "asc" },
          distinct: ["chatSessionId"],
          select: { chatSessionId: true, content: true },
        })
      : [];
    const previewBySession = new Map(firstQuestions.map((m) => [m.chatSessionId, m.content]));
    const lastSession = sessions[sessions.length - 1];
    const nextCursor = fetched.length > limit && lastSession ? `${lastSession.createdAt.toISOString()}|${lastSession.id}` : null;
    const allChunkIds = [...new Set(sessions.flatMap((s) => s.messages.flatMap((m) => m.sourceChunkIds)))];
    const chunkDocs = allChunkIds.length
      ? await tx.documentChunk.findMany({
          where: { tenantId, id: { in: allChunkIds } },
          select: { id: true, document: { select: { id: true, fileName: true } } },
        })
      : [];
    const docByChunk = new Map(chunkDocs.map((c) => [c.id, c.document]));
    const allMessageIds = sessions.flatMap((s) => s.messages.map((m) => m.id));
    const flaggedIds = new Set(
      allMessageIds.length
        ? (
            await tx.moderationItem.findMany({
              where: { tenantId, chatMessageId: { in: allMessageIds }, status: { in: [...VISIBLE_FLAG_STATUSES] } },
              select: { chatMessageId: true },
            })
          ).map((f) => f.chatMessageId as string)
        : [],
    );

    const logs = sessions
      .filter((s) => s.messages.length > 0)
      .map((s): ChatLogRow => {
        const docs = new Map<string, string>();
        let removed = 0;
        for (const m of s.messages) {
          for (const cid of m.sourceChunkIds) {
            const d = docByChunk.get(cid);
            if (d) docs.set(d.id, d.fileName);
            else removed++;
          }
        }
        const assistant = s.messages.filter((m) => m.role === "assistant");
        return {
          sessionId: s.id,
          customerName: s.user?.name ?? null,
          createdAt: s.createdAt.toISOString(),
          lastMessageAt: s.messages[s.messages.length - 1].createdAt.toISOString(),
          preview: (previewBySession.get(s.id) ?? "").slice(0, PREVIEW_CHARS),
          messageCount: s.messages.length,
          citedDocuments: [...docs].map(([id, fileName]) => ({ id, fileName })),
          removedSourceCount: removed,
          // A tool-assisted answer is grounded in tool results even without document chunks.
          ungrounded: assistant.length > 0 && assistant.every((m) => m.sourceChunkIds.length === 0 && !(toolsOf(m.agentMeta)?.length)),
          anomalyFlagged: s.messages.some((m) => flaggedIds.has(m.id)),
          thumbsUp: s.messages.reduce((n, m) => n + countRatings(m.feedback).up, 0),
          thumbsDown: s.messages.reduce((n, m) => n + countRatings(m.feedback).down, 0),
          smartAnswers: s.messages.filter((m) => m.agentMeta !== null && m.role === "assistant").length,
        };
      });
    return { logs, nextCursor };
  });
}

export async function getChatThread(tenantId: string, sessionId: string): Promise<ChatLogMessage[] | null> {
  return withTenantContext(tenantId, async (tx) => {
    const session = await tx.chatSession.findFirst({
      where: { id: sessionId, tenantId },
      select: { messages: { orderBy: { createdAt: "asc" }, include: { feedback: { select: { rating: true, reason: true } } } } },
    });
    if (!session) return null;
    const ids = [...new Set(session.messages.flatMap((m) => m.sourceChunkIds))];
    const chunks = ids.length
      ? await tx.documentChunk.findMany({
          where: { tenantId, id: { in: ids } },
          select: { id: true, document: { select: { id: true, fileName: true } } },
        })
      : [];
    const docByChunk = new Map(chunks.map((c) => [c.id, c.document]));
    const msgIds = session.messages.map((m) => m.id);
    const flaggedIds = new Set(
      msgIds.length
        ? (
            await tx.moderationItem.findMany({
              where: { tenantId, chatMessageId: { in: msgIds }, status: { in: [...VISIBLE_FLAG_STATUSES] } },
              select: { chatMessageId: true },
            })
          ).map((f) => f.chatMessageId as string)
        : [],
    );
    return session.messages.map((m): ChatLogMessage => {
      const seen = new Map<string, string>();
      for (const cid of m.sourceChunkIds) {
        const d = docByChunk.get(cid);
        if (d) seen.set(d.id, d.fileName);
      }
      return {
        id: m.id,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt.toISOString(),
        sources: [...seen].map(([id, fileName]) => ({ id, fileName })),
        ungrounded: m.role === "assistant" && m.sourceChunkIds.length === 0 && !(toolsOf(m.agentMeta)?.length),
        anomalyFlagged: flaggedIds.has(m.id),
        thumbsUp: countRatings(m.feedback).up,
        thumbsDown: countRatings(m.feedback).down,
        reasons: m.feedback.filter((f) => f.rating === "down" && f.reason).map((f) => f.reason as string),
        tools: m.role === "assistant" ? toolsOf(m.agentMeta) : null,
      };
    });
  });
}

export interface FeedbackSummary {
  up: number;
  down: number;
  reasons: Array<{ reason: string; count: number }>;
  /** Window of the counts. */
  days: number;
}

/** RAG-2: the tenant's answer-feedback totals for the last `days` days (tenant RLS + explicit tenantId). */
export async function getFeedbackSummary(tenantId: string, days = 90): Promise<FeedbackSummary> {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await withTenantContext(tenantId, (tx) =>
    tx.chatMessageFeedback.groupBy({ by: ["rating", "reason"], where: { tenantId, createdAt: { gte: since } }, _count: { _all: true } }),
  );
  let up = 0;
  let down = 0;
  const reasons = new Map<string, number>();
  for (const r of rows) {
    if (r.rating === "up") up += r._count._all;
    else if (r.rating === "down") {
      down += r._count._all;
      if (r.reason) reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + r._count._all);
    }
  }
  return { up, down, reasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count), days };
}
