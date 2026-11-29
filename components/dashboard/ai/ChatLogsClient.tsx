"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, ChevronRight, FileText, Flag, MessageSquareText, ThumbsDown, ThumbsUp, TriangleAlert, User, Wrench } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/EmptyState";
import { TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { cn } from "@/lib/utils";
import type { ChatLogMessage, ChatLogRow, FeedbackSummary } from "@/lib/rag/chat-logs";
import { FEEDBACK_REASONS } from "@/lib/ai/chat/feedback-shared";
import { TOOL_LABELS } from "@/lib/ai/tools/tool-labels";
import { isToolName } from "@/lib/ai/tools/tool-names";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const dateFormatter = (timeZone: string) => {
  const f = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone });
  // an unparseable ISO string must not throw RangeError and blank the table
  return { format: (d: Date) => (Number.isNaN(d.getTime()) ? "Date unavailable" : f.format(d)) };
};

function Sources({ row }: { row: ChatLogRow }) {
  if (row.citedDocuments.length === 0) {
    if (row.removedSourceCount > 0) return <span className="text-xs text-muted-foreground/80 italic">Source document removed</span>;
    return row.ungrounded ? (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning-ink shadow-2xs">
        <TriangleAlert className="size-3.5 shrink-0 text-warning-ink" aria-hidden="true" />
        No source &mdash; ungrounded
      </span>
    ) : (
      <span className="font-mono text-xs text-muted-foreground">&mdash;</span>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {row.citedDocuments.map((d) => (
        <span
          key={d.id}
          className="inline-flex max-w-40 items-center gap-1 truncate rounded-md border border-border/70 bg-card/60 px-2 py-0.5 font-mono text-xs text-foreground/90 shadow-2xs transition-colors duration-150 hover:border-primary/40 motion-reduce:transition-none"
          title={d.fileName}
        >
          <FileText className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="truncate">{d.fileName}</span>
        </span>
      ))}
      {row.removedSourceCount > 0 && (
        <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 text-xs text-muted-foreground">
          + removed document
        </span>
      )}
    </div>
  );
}

function Thread({ sessionId }: { sessionId: string }) {
  const [messages, setMessages] = useState<ChatLogMessage[] | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch(`/api/dashboard/ai/chat-logs/${sessionId}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      setMessages(((await res.json()) as { messages: ChatLogMessage[] }).messages);
    } catch {
      setError(true);
    }
  }, [sessionId]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  if (error) {
    return (
      <ListErrorPanel noun="messages" onRetry={() => load()} />
    );
  }
  if (!messages)
    return (
      <div role="status" aria-busy="true" aria-label="Loading conversation" className="flex flex-col gap-3 py-2">
        <span className="sr-only">Loading conversation</span>
        <Skeleton aria-hidden="true" className="h-14 w-3/5 self-start rounded-2xl rounded-tl-xs motion-reduce:animate-none" />
        <Skeleton aria-hidden="true" className="h-20 w-4/5 self-end rounded-2xl rounded-tr-xs motion-reduce:animate-none" />
      </div>
    );
  return (
    <ol tabIndex={0} className={cn("flex max-h-[30rem] flex-col gap-3.5 overflow-y-auto rounded-xl p-1 pr-2 outline-none", FOCUS_RING)} aria-label="Conversation">
      {messages.map((m) => {
        const isUser = m.role === "user";
        return (
          <li
            key={m.id}
            className={cn(
              "max-w-[88%] px-4 py-3.5 text-sm shadow-2xs backdrop-blur-xs sm:max-w-prose transition-all duration-150 motion-reduce:transition-none",
              isUser
                ? "self-start rounded-2xl rounded-tl-xs border border-border/80 bg-card/95"
                : "self-end rounded-2xl rounded-tr-xs border border-primary/25 bg-primary/5"
            )}
          >
            <div className="mb-1.5 flex items-center gap-1.5">
              {isUser ? (
                <User className="size-3.5 text-muted-foreground" aria-hidden="true" />
              ) : (
                <Bot className="size-3.5 text-primary" aria-hidden="true" />
              )}
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {isUser ? "Customer" : "Assistant"}
              </span>
            </div>
            <p className="whitespace-pre-wrap break-words leading-relaxed text-foreground">{m.content}</p>
            {m.role === "assistant" && (
              <div
                className={cn(
                  "mt-2.5 rounded-xl border p-2.5 text-xs shadow-2xs",
                  m.ungrounded
                    ? "border-warning/30 bg-warning/10 font-medium text-foreground"
                    : "border-border/60 bg-background/60 text-muted-foreground"
                )}
              >
                {m.ungrounded && <TriangleAlert className="mr-1.5 inline size-3.5 align-text-bottom text-warning-ink" aria-hidden="true" />}
                {m.ungrounded ? "No source — ungrounded" : `Sources: ${m.sources.map((s) => s.fileName).join(", ") || "removed document"}`}
              </div>
            )}
            {m.role === "assistant" && m.tools && m.tools.length > 0 && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-background/60 px-2.5 py-1 text-xs text-muted-foreground shadow-2xs">
                <Wrench className="size-3.5 text-primary-ink" aria-hidden="true" />
                Smart assistant used: {m.tools.map((t) => (isToolName(t) ? TOOL_LABELS[t].label : t)).join(", ")}
              </p>
            )}
            {m.role === "assistant" && (m.thumbsUp > 0 || m.thumbsDown > 0) && (
              <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-muted-foreground">
                {m.thumbsUp > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-success/30 bg-success/10 px-2 py-0.5 font-mono font-medium tabular-nums text-foreground shadow-2xs" aria-label={`${m.thumbsUp} thumbs up`}>
                    <ThumbsUp className="size-3.5 text-success" aria-hidden="true" /> {m.thumbsUp}
                  </span>
                )}
                {m.thumbsDown > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-2 py-0.5 font-mono font-medium tabular-nums text-foreground shadow-2xs" aria-label={`${m.thumbsDown} thumbs down`}>
                    <ThumbsDown className="size-3.5 text-destructive" aria-hidden="true" /> {m.thumbsDown}
                  </span>
                )}
                {m.reasons.length > 0 && (
                  <span className="rounded-md border border-border/60 bg-background/60 px-2 py-0.5 shadow-2xs">
                    Reason: {[...new Set(m.reasons)].map((r) => FEEDBACK_REASONS.find((f) => f.value === r)?.label ?? r).join(", ")}
                  </span>
                )}
              </div>
            )}
            {m.anomalyFlagged && (
              <p className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 text-xs font-semibold text-foreground shadow-2xs">
                <Flag className="size-3.5 text-destructive" aria-hidden="true" />
                Flagged for platform safety review
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

export function ChatLogsClient({ timeZone = "UTC" }: { timeZone?: string } = {}) {
  const [rows, setRows] = useState<ChatLogRow[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  // RAG-2: filter to conversations with at least one thumbs-down + the feedback totals of the window.
  const [onlyDown, setOnlyDown] = useState(false);
  const [summary, setSummary] = useState<FeedbackSummary | null>(null);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch(`/api/dashboard/ai/chat-logs${onlyDown ? "?feedback=down" : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const body = (await res.json()) as { logs: ChatLogRow[]; nextCursor: string | null; feedback?: FeedbackSummary };
      setRows(body.logs);
      setNextCursor(body.nextCursor);
      if (body.feedback) setSummary(body.feedback);
    } catch {
      setError(true);
    }
  }, [onlyDown]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  if (error) {
    return (
      <ListErrorPanel noun="chat logs" onRetry={() => load()} />
    );
  }
  if (!rows) return <TableSkeleton rows={6} cols={7} />;
  if (rows.length === 0 && !onlyDown) {
    return (
      <EmptyState
        icon={MessageSquareText}
        title="No conversations yet"
        description="Customer chats with your assistant will appear here, with the documents each answer was based on."
      />
    );
  }

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/dashboard/ai/chat-logs?cursor=${encodeURIComponent(nextCursor)}${onlyDown ? "&feedback=down" : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const body = (await res.json()) as { logs: ChatLogRow[]; nextCursor: string | null };
      setRows((prev) => [...(prev ?? []), ...body.logs.filter((l) => !(prev ?? []).some((r) => r.sessionId === l.sessionId))]);
      setNextCursor(body.nextCursor);
    } catch {
      // Keep the conversations already on screen; a failed page must not replace them with a full-page error.
      toast.error("Couldn't load more conversations. Try again.");
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <FeedbackBar summary={summary} onlyDown={onlyDown} onToggle={() => { setRows(null); setOnlyDown((v) => !v); }} />
      {rows.length === 0 ? (
        <EmptyState icon={ThumbsDown} title="No thumbs-down answers" description="Nobody has marked an answer as bad. Weak answers will show up here." />
      ) : (
        <ChatLogsTable rows={rows} timeZone={timeZone} />
      )}
      {nextCursor && (
        <Button
          type="button"
          variant="outline"
          size="touch"
          disabled={loadingMore}
          aria-busy={loadingMore || undefined}
          onClick={() => void loadMore()}
          className={cn("self-center rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
        >
          {loadingMore ? "Loading..." : "Load more conversations"}
        </Button>
      )}
    </div>
  );
}

/** RAG-2: feedback totals + the "only thumbs down" filter. Presentational (exported for server-render tests). */
export function FeedbackBar({ summary, onlyDown, onToggle }: { summary: FeedbackSummary | null; onlyDown: boolean; onToggle: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3.5 rounded-xl border border-border/80 bg-card/70 p-4 shadow-2xs backdrop-blur-xs" data-testid="feedback-bar">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground" aria-label="Answer feedback totals">
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs">
          <ThumbsUp className="size-3.5 text-success" aria-hidden="true" />
          <span className="font-mono font-semibold tabular-nums text-foreground">{summary?.up ?? 0}</span> helpful
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs">
          <ThumbsDown className="size-3.5 text-destructive" aria-hidden="true" />
          <span className="font-mono font-semibold tabular-nums text-foreground">{summary?.down ?? 0}</span> not helpful
        </span>
        <span className="rounded-md border border-border/60 bg-muted/50 px-2 py-0.5 font-mono text-xs tabular-nums text-muted-foreground">
          last {summary?.days ?? 90} days
        </span>
      </div>
      <Button
        type="button"
        variant={onlyDown ? "default" : "outline"}
        size="touch"
        aria-pressed={onlyDown}
        onClick={onToggle}
        className={cn(
          "rounded-lg shadow-2xs transition-all duration-150 active:scale-95 motion-reduce:transition-none motion-reduce:transform-none",
          FOCUS_RING
        )}
      >
        <ThumbsDown className="size-4" aria-hidden="true" />
        {onlyDown ? "Showing thumbs down only" : "Show thumbs down only"}
      </Button>
    </div>
  );
}

const ROW_GRID = "grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 lg:grid-cols-[2.75rem_minmax(7rem,1.1fr)_9rem_minmax(9rem,2fr)_minmax(8rem,1.3fr)_6.5rem_5.5rem]";

/**
 * Presentational conversation list (exported so every row state can be server-rendered in tests). One responsive grid:
 * a table-like row from md up, a stacked card below, so nothing scrolls sideways on a phone.
 */
export function ChatLogsTable({ rows, initialOpen = null, timeZone = "UTC" }: { rows: ChatLogRow[]; initialOpen?: string | null; timeZone?: string }) {
  const dateFmt = dateFormatter(timeZone);
  const [open, setOpen] = useState<string | null>(initialOpen);
  return (
    <div className="overflow-hidden rounded-xl border border-border/80 bg-card/70 shadow-2xs backdrop-blur-xs">
      <div aria-hidden="true" className={cn(ROW_GRID, "hidden border-b border-border/70 bg-muted/40 px-3.5 py-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80 lg:grid")}>
        <span />
        <span>Customer</span>
        <span>Date</span>
        <span>Message</span>
        <span>Cited sources</span>
        <span>Feedback</span>
        <span>Flag</span>
      </div>
      <ul aria-label="Conversations" className="divide-y divide-border/60">
        {rows.map((r) => {
          const isOpen = open === r.sessionId;
          const who = r.customerName ?? "Guest";
          return (
            <li
              key={r.sessionId}
              className={cn(
                "transition-colors duration-150 hover:bg-muted/20 motion-reduce:transition-none",
                isOpen && "bg-muted/25 border-l-2 border-l-primary"
              )}
            >
              <div className={cn(ROW_GRID, "px-3.5 py-3")}>
                <Button
                  type="button"
                  variant="ghost"
                  size="touch-icon"
                  aria-expanded={isOpen}
                  aria-controls={`thread-${r.sessionId}`}
                  aria-label={`${isOpen ? "Collapse" : "Expand"} conversation with ${who}`}
                  onClick={() => setOpen(isOpen ? null : r.sessionId)}
                  className={cn(
                    "max-lg:row-span-3 rounded-lg hover:bg-muted/60 active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none",
                    FOCUS_RING
                  )}
                >
                  <ChevronRight className={cn("size-4 transition-transform duration-200 motion-reduce:transition-none", isOpen && "rotate-90")} aria-hidden="true" />
                </Button>
                <span className="flex min-w-0 items-center gap-2.5 font-medium">
                  <span
                    aria-hidden="true"
                    className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-primary/20 bg-primary/10 text-xs font-bold text-primary-ink shadow-2xs"
                  >
                    {who.trim().charAt(0).toUpperCase() || "G"}
                  </span>
                  <span className="min-w-0 truncate text-sm font-medium tracking-tight text-foreground" title={r.customerName ?? undefined}>
                    {who}
                  </span>
                  <time dateTime={r.createdAt} className="ml-auto shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground lg:hidden">
                    {dateFmt.format(new Date(r.createdAt))}
                  </time>
                </span>
                <time dateTime={r.createdAt} className="hidden whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground lg:block">
                  {dateFmt.format(new Date(r.createdAt))}
                </time>
                <p className="min-w-0 text-sm text-foreground/90 max-lg:col-start-2 max-lg:line-clamp-2 lg:truncate" title={r.preview}>
                  {r.preview}
                </p>
                <div className="min-w-0 max-lg:col-start-2">
                  <Sources row={r} />
                </div>
                <div className="max-lg:col-start-2">
                  {r.thumbsUp + r.thumbsDown + r.smartAnswers > 0 ? (
                    <span className="inline-flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {r.thumbsUp > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-success/30 bg-success/10 px-1.5 py-0.5 font-mono text-xs tabular-nums text-foreground shadow-2xs" aria-label={`${r.thumbsUp} thumbs up`}>
                          <ThumbsUp className="size-3 text-success" aria-hidden="true" /> {r.thumbsUp}
                        </span>
                      )}
                      {r.thumbsDown > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 font-mono text-xs tabular-nums text-foreground shadow-2xs font-medium" aria-label={`${r.thumbsDown} thumbs down`}>
                          <ThumbsDown className="size-3 text-destructive" aria-hidden="true" /> {r.thumbsDown}
                        </span>
                      )}
                      {r.smartAnswers > 0 && (
                        <span className="rounded-md border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary-ink shadow-2xs">
                          Smart
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="font-mono text-xs text-muted-foreground max-lg:sr-only">&mdash;<span className="sr-only"> No feedback</span></span>
                  )}
                </div>
                <div className="max-lg:col-start-2">
                  {r.anomalyFlagged && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-0.5 text-xs font-semibold text-foreground shadow-2xs">
                      <Flag className="size-3.5 text-destructive" aria-hidden="true" />
                      Flagged
                    </span>
                  )}
                </div>
              </div>
              {isOpen && (
                <div id={`thread-${r.sessionId}`} className="border-t border-border/70 bg-muted/20 p-4 sm:p-5">
                  <Thread sessionId={r.sessionId} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
