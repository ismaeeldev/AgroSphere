"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Flag, MessageSquareText, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/EmptyState";
import { TableSkeleton } from "@/components/shared/LoadingSkeleton";
import { cn } from "@/lib/utils";
import type { ChatLogMessage, ChatLogRow } from "@/lib/rag/chat-logs";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const dateFmt = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });

function Sources({ row }: { row: ChatLogRow }) {
  if (row.citedDocuments.length === 0) {
    if (row.removedSourceCount > 0) return <span className="text-xs text-muted-foreground">Source document removed</span>;
    return row.ungrounded ? (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
        <TriangleAlert className="size-3.5 shrink-0 text-warning" aria-hidden="true" />
        No source &mdash; ungrounded
      </span>
    ) : (
      <span className="text-xs text-muted-foreground">&mdash;</span>
    );
  }
  return (
    <div className="flex flex-wrap gap-1">
      {row.citedDocuments.map((d) => (
        <span key={d.id} className="max-w-40 truncate rounded-full bg-muted px-2 py-0.5 text-xs" title={d.fileName}>
          {d.fileName}
        </span>
      ))}
      {row.removedSourceCount > 0 && <span className="text-xs text-muted-foreground">+ removed document</span>}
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
      <div role="alert" className="flex items-center gap-3 text-sm">
        Couldn&apos;t load this conversation.
        <Button type="button" variant="outline" size="touch" onClick={() => void load()} className={FOCUS_RING}>
          Try again
        </Button>
      </div>
    );
  }
  if (!messages) return <div role="status" aria-busy="true" aria-label="Loading conversation" className="h-16 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />;
  return (
    <ol className="flex flex-col gap-3" aria-label="Conversation">
      {messages.map((m) => (
        <li key={m.id} className={cn("max-w-prose rounded-lg px-3 py-2 text-sm", m.role === "user" ? "self-start bg-muted" : "self-end bg-primary/10")}>
          <p className="mb-1 text-xs font-medium text-muted-foreground">{m.role === "user" ? "Customer" : "Assistant"}</p>
          <p className="whitespace-pre-wrap break-words">{m.content}</p>
          {m.role === "assistant" && (
            <p className={cn("mt-1 text-xs", m.ungrounded ? "font-medium text-foreground" : "text-muted-foreground")}>
              {m.ungrounded && <TriangleAlert className="mr-1 inline size-3.5 align-text-bottom text-warning" aria-hidden="true" />}
              {m.ungrounded ? "No source — ungrounded" : `Sources: ${m.sources.map((s) => s.fileName).join(", ") || "removed document"}`}
            </p>
          )}
          {m.anomalyFlagged && (
            <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-foreground">
              <Flag className="size-3.5 text-destructive" aria-hidden="true" />
              Flagged for platform safety review
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

export function ChatLogsClient() {
  const [rows, setRows] = useState<ChatLogRow[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch("/api/dashboard/ai/chat-logs", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const body = (await res.json()) as { logs: ChatLogRow[]; nextCursor: string | null };
      setRows(body.logs);
      setNextCursor(body.nextCursor);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  if (error) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
        <p>Couldn&apos;t load chat logs.</p>
        <Button type="button" variant="outline" size="touch" onClick={() => void load()} className={FOCUS_RING}>
          Try again
        </Button>
      </div>
    );
  }
  if (!rows) return <TableSkeleton rows={6} cols={5} />;
  if (rows.length === 0) {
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
      const res = await fetch(`/api/dashboard/ai/chat-logs?cursor=${encodeURIComponent(nextCursor)}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const body = (await res.json()) as { logs: ChatLogRow[]; nextCursor: string | null };
      setRows((prev) => [...(prev ?? []), ...body.logs.filter((l) => !(prev ?? []).some((r) => r.sessionId === l.sessionId))]);
      setNextCursor(body.nextCursor);
    } catch {
      setError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <ChatLogsTable rows={rows} />
      {nextCursor && (
        <Button type="button" variant="outline" size="touch" disabled={loadingMore} aria-busy={loadingMore || undefined} onClick={() => void loadMore()} className={cn("self-center", FOCUS_RING)}>
          {loadingMore ? "Loading..." : "Load more conversations"}
        </Button>
      )}
    </div>
  );
}

/** Presentational table (exported so every row state can be server-rendered in tests). */
export function ChatLogsTable({ rows, initialOpen = null }: { rows: ChatLogRow[]; initialOpen?: string | null }) {
  const [open, setOpen] = useState<string | null>(initialOpen);
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-12">
              <span className="sr-only">Expand</span>
            </TableHead>
            <TableHead>Customer</TableHead>
            <TableHead>Date</TableHead>
            <TableHead>Message</TableHead>
            <TableHead>Cited sources</TableHead>
            <TableHead>Flag</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const isOpen = open === r.sessionId;
            return (
              <Fragment key={r.sessionId}>
                <TableRow>
                  <TableCell>
                    <Button
                      type="button"
                      variant="ghost"
                      size="touch-icon"
                      aria-expanded={isOpen}
                      aria-controls={`thread-${r.sessionId}`}
                      aria-label={`${isOpen ? "Collapse" : "Expand"} conversation with ${r.customerName ?? "Guest"}`}
                      onClick={() => setOpen(isOpen ? null : r.sessionId)}
                      className={FOCUS_RING}
                    >
                      {isOpen ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronRight className="size-4" aria-hidden="true" />}
                    </Button>
                  </TableCell>
                  <TableCell className="font-medium">{r.customerName ?? "Guest"}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{dateFmt.format(new Date(r.createdAt))}</TableCell>
                  <TableCell className="max-w-xs truncate" title={r.preview}>
                    {r.preview}
                  </TableCell>
                  <TableCell>
                    <Sources row={r} />
                  </TableCell>
                  <TableCell>
                    {r.anomalyFlagged && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-destructive/20 px-2.5 py-1 text-xs font-medium text-foreground">
                        <Flag className="size-3.5 text-destructive" aria-hidden="true" />
                        Flagged
                      </span>
                    )}
                  </TableCell>
                </TableRow>
                {isOpen && (
                  <TableRow id={`thread-${r.sessionId}`} className="bg-muted/30 hover:bg-muted/30">
                    <TableCell colSpan={6} className="p-4">
                      <Thread sessionId={r.sessionId} />
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
