"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
import { DataTable } from "@/components/shared/DataTable";
import { ShimmeringSkeleton } from "@/components/shared/LoadingSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { QueueDetail, QueueRow } from "@/lib/moderation/queue";

// Module 11.4 - Super Admin moderation queue UI. Tokens only (no hard-coded colors), the shared DataTable /
// EmptyState, skeleton + error + empty states, 44px minimum targets (min-h-11), reduced-motion safe (spinners use
// motion-reduce:animate-none; shared primitives honor prefers-reduced-motion), and a confirm dialog before any
// rejection.

const REASON_MIN = 10;
const REASON_MAX = 1000;

const TYPE_LABEL: Record<QueueRow["contentType"], string> = {
  document: "Document",
  chat_response: "Chat Response",
  case_study: "Case Study",
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC";
}

function SlaCell({ row }: { row: QueueRow }) {
  if (!row.sla) {
    return (
      <span className="text-muted-foreground" aria-label="No SLA">
        &mdash;
      </span>
    );
  }
  const tone =
    row.sla.state === "overdue" ? "text-destructive font-semibold" : row.sla.state === "due_today" ? "text-warning font-medium" : "text-muted-foreground";
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs", tone)}>
      {row.sla.state !== "ok" && <AlertTriangle className="size-3.5" aria-hidden="true" />}
      {row.sla.label}
    </span>
  );
}

function Spinner() {
  return <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />;
}

export function ModerationQueueClient({ initialRows, loadError }: { initialRows: QueueRow[]; loadError: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<QueueRow[]>(initialRows);
  const [reviewing, setReviewing] = useState<QueueRow | null>(null);
  const [detail, setDetail] = useState<QueueDetail | null>(null);
  const [detailState, setDetailState] = useState<"idle" | "loading" | "error">("idle");
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);

  const loadDetail = useCallback(async (row: QueueRow) => {
    setDetail(null);
    setDetailState("loading");
    try {
      const res = await fetch(`/api/super-admin/moderation/${row.id}`, { cache: "no-store" });
      if (!res.ok) throw new Error("bad status");
      setDetail(((await res.json()) as { item: QueueDetail }).item);
      setDetailState("idle");
    } catch {
      setDetailState("error");
    }
  }, []);

  const openReview = useCallback(
    (row: QueueRow) => {
      setReviewing(row);
      setActionError(null);
      setReason("");
      setReasonError(null);
      void loadDetail(row);
    },
    [loadDetail],
  );

  function closeReview() {
    setReviewing(null);
    setDetail(null);
    setRejectOpen(false);
  }

  async function act(action: "approve" | "reject" | "acknowledge" | "dismiss") {
    if (!reviewing) return;
    setBusy(action);
    setActionError(null);
    try {
      const res = await fetch(`/api/super-admin/moderation/${reviewing.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason: action === "reject" ? reason.trim() : undefined }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        if (body.error === "invalid_reason") setReasonError(body.message ?? "Reason must be between 10 and 1000 characters.");
        else setActionError(body.message ?? "Could not complete this action.");
        if (res.status === 409) setRows((r) => r.filter((x) => x.id !== reviewing.id));
        return;
      }
      setRows((r) => r.filter((x) => x.id !== reviewing.id));
      closeReview();
      router.refresh();
    } catch {
      setActionError("Something went wrong. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  function confirmReject() {
    const len = reason.trim().length;
    if (len < REASON_MIN || len > REASON_MAX) {
      setReasonError("Reason must be between 10 and 1000 characters.");
      return;
    }
    void act("reject");
  }

  const columns = useMemo<ColumnDef<QueueRow, unknown>[]>(
    () => [
      {
        id: "type",
        header: "Content",
        cell: ({ row }) => <Badge variant="outline">{TYPE_LABEL[row.original.contentType]}</Badge>,
      },
      {
        id: "tenant",
        header: "Tenant",
        accessorFn: (r) => r.tenantName,
        cell: ({ row }) => <span className="font-medium">{row.original.tenantName}</span>,
      },
      {
        id: "reason",
        header: "Flagged reason",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="block max-w-xs truncate text-sm text-muted-foreground" title={row.original.reason}>
            {row.original.reason}
          </span>
        ),
      },
      {
        id: "date",
        header: "Flagged",
        accessorFn: (r) => r.createdAt,
        cell: ({ row }) => <span className="whitespace-nowrap text-sm">{formatDate(row.original.createdAt)}</span>,
      },
      {
        id: "status",
        header: "Status",
        accessorFn: (r) => r.status,
        cell: ({ row }) => (
          <Badge variant={row.original.status === "flagged" ? "destructive" : "secondary"}>
            {row.original.status === "flagged" ? "Flagged" : "Pending review"}
          </Badge>
        ),
      },
      { id: "sla", header: "SLA", enableSorting: false, cell: ({ row }) => <SlaCell row={row.original} /> },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        meta: { className: "text-right" },
        cell: ({ row }) => (
          <Button
            variant="outline"
            className="min-h-11 min-w-11 px-4"
            onClick={() => openReview(row.original)}
            aria-label={`Review ${TYPE_LABEL[row.original.contentType]} from ${row.original.tenantName}`}
          >
            Review
          </Button>
        ),
      },
    ],
    [openReview],
  );

  if (loadError) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-12 text-center">
        <AlertTriangle className="size-8 text-destructive" aria-hidden="true" />
        <p className="font-heading text-base font-semibold">The moderation queue could not be loaded</p>
        <p className="max-w-sm text-sm text-muted-foreground">Check your connection and try again. Nothing was changed.</p>
        <Button className="min-h-11 px-5" onClick={() => router.refresh()}>
          Try again
        </Button>
      </div>
    );
  }

  const isDoc = reviewing?.contentType === "document";

  return (
    <>
      <DataTable<QueueRow>
        columns={columns}
        data={rows}
        getRowId={(r) => r.id}
        emptyState={{ icon: ShieldCheck, title: "Nothing pending review", description: "Flagged content will appear here." }}
      />

      <Dialog open={reviewing !== null} onOpenChange={(o) => (o ? undefined : closeReview())}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="font-heading">
              {reviewing ? `${TYPE_LABEL[reviewing.contentType]} - ${reviewing.tenantName}` : "Review"}
            </DialogTitle>
            <DialogDescription>{reviewing?.reason}</DialogDescription>
          </DialogHeader>

          {reviewing?.sla && (
            <p className="text-sm">
              <SlaCell row={reviewing} />
            </p>
          )}

          <div className="min-h-24" aria-live="polite">
            {detailState === "loading" && (
              <div className="space-y-2" role="status" aria-label="Loading content">
                <ShimmeringSkeleton className="h-4 w-full" />
                <ShimmeringSkeleton className="h-4 w-11/12" />
                <ShimmeringSkeleton className="h-4 w-2/3" />
              </div>
            )}
            {detailState === "error" && (
              <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
                <span>The content could not be loaded.</span>
                <Button variant="outline" className="min-h-11" onClick={() => reviewing && void loadDetail(reviewing)}>
                  Retry
                </Button>
              </div>
            )}
            {detail && !detail.transcript && (
              <pre
                className="whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-3 font-sans text-sm"
                tabIndex={0}
                aria-label={`${detail.title} content`}
              >
                {detail.body}
              </pre>
            )}
            {detail?.transcript && (
              <ol className="space-y-2" aria-label="Chat transcript">
                {detail.transcript.map((m, i) => (
                  <li key={i} className={cn("rounded-lg border p-3 text-sm", m.flagged ? "border-destructive/50 bg-destructive/5" : "bg-muted/40")}>
                    <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {m.role === "user" ? "Farmer" : "Assistant"}
                      {m.flagged && " (flagged)"}
                    </p>
                    <p className="whitespace-pre-wrap break-words">{m.content}</p>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {actionError && (
            <p role="alert" className="text-sm text-destructive">
              {actionError}
            </p>
          )}

          <DialogFooter className="gap-2 sm:gap-2">
            {isDoc ? (
              <>
                <Button variant="destructive" className="min-h-11 px-5" disabled={busy !== null} onClick={() => setRejectOpen(true)}>
                  Reject
                </Button>
                <Button className="min-h-11 px-5" disabled={busy !== null} onClick={() => void act("approve")}>
                  {busy === "approve" && <Spinner />}
                  Approve
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" className="min-h-11 px-5" disabled={busy !== null} onClick={() => void act("dismiss")}>
                  {busy === "dismiss" && <Spinner />}
                  Dismiss
                </Button>
                <Button className="min-h-11 px-5" disabled={busy !== null} onClick={() => void act("acknowledge")}>
                  {busy === "acknowledge" && <Spinner />}
                  Acknowledge
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reject this document?</AlertDialogTitle>
            <AlertDialogDescription>
              The tenant is emailed this reason and must upload a corrected version as a new document. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <label htmlFor="reject-reason" className="text-sm font-medium">
              Reason for rejection
            </label>
            <Textarea
              id="reject-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError(null);
              }}
              aria-invalid={reasonError ? true : undefined}
              aria-describedby="reject-reason-help"
              className="min-h-28"
            />
            <p id="reject-reason-help" className={cn("text-xs", reasonError ? "text-destructive" : "text-muted-foreground")} role={reasonError ? "alert" : undefined}>
              {reasonError ?? `${reason.trim().length}/${REASON_MAX} characters (minimum ${REASON_MIN}).`}
            </p>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 px-5">Cancel</AlertDialogCancel>
            <Button variant="destructive" className="min-h-11 px-5" disabled={busy === "reject"} onClick={confirmReject}>
              {busy === "reject" && <Spinner />}
              Reject document
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
