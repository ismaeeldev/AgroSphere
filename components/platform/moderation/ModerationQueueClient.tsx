"use client";

import { stepUpFetch } from "@/components/platform/step-up";
import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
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
import { toast } from "@/lib/toast";
import { MODERATION_NETWORK_MESSAGE, moderationOutcome } from "@/lib/ai/client-feedback-qa11d";
import { handleSessionExpired } from "@/components/platform/settings/api";
import { cn } from "@/lib/utils";
import type { QueueDetail, QueueRow, ResolvedRow } from "@/lib/moderation/queue";

// Module 11.4 - Super Admin moderation queue UI. Tokens only (no hard-coded colors), the shared DataTable /
// EmptyState, skeleton + error + empty states, 44px minimum targets (min-h-11), reduced-motion safe (spinners use
// motion-reduce:animate-none; shared primitives honor prefers-reduced-motion), and a confirm dialog before any
// rejection.

type View = "open" | "resolved";
// SRS 2.6.2 / 13.4 UI reference: "Pending Documents" and "Chat Anomalies" tabs (+ case studies flagged by 11.4, + Resolved).
type Tab = "documents" | "chat" | "case_study" | "resolved";
const TAB_LABEL: Record<Tab, string> = { documents: "Pending Documents", chat: "Chat Anomalies", case_study: "Case Studies", resolved: "Resolved" };
const TAB_TYPE: Record<Exclude<Tab, "resolved">, QueueRow["contentType"]> = { documents: "document", chat: "chat_response", case_study: "case_study" };
const RESOLVED_LABEL: Record<ResolvedRow["status"], string> = { approved: "Approved", rejected: "Rejected", acknowledged: "Acknowledged", dismissed: "Dismissed" };

const REASON_MIN = 10;
const REASON_MAX = 1000;

const TYPE_LABEL: Record<QueueRow["contentType"], string> = {
  document: "Document",
  chat_response: "Chat Response",
  case_study: "Case Study",
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Date unavailable";
  return d.toLocaleString("en-GB", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC";
}

function SlaCell({ row }: { row: QueueRow }) {
  if (!row.sla) {
    return (
      <span className="text-muted-foreground" aria-label="No SLA">
        &mdash;
      </span>
    );
  }
  // Same Badge tones as the ticket inbox's SlaBadge (components/support/TicketBits.tsx): ok / nearing / breached.
  const tone =
    row.sla.state === "overdue" ? "bg-destructive/10 text-destructive" : row.sla.state === "due_today" ? "bg-warning/20 text-warning-ink" : "bg-muted text-muted-foreground";
  return (
    <Badge className={cn("gap-1", tone)}>
      {row.sla.state !== "ok" && <AlertTriangle className="size-3.5" aria-hidden="true" />}
      {row.sla.label}
    </Badge>
  );
}

function Spinner() {
  return <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />;
}

export function ModerationQueueClient({ initialRows, initialCursor = null, loadError }: { initialRows: QueueRow[]; initialCursor?: string | null; loadError: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<QueueRow[]>(initialRows);
  const [reviewing, setReviewing] = useState<QueueRow | null>(null);
  const [detail, setDetail] = useState<QueueDetail | null>(null);
  const [detailState, setDetailState] = useState<"idle" | "loading" | "error">("idle");
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [escalateOpen, setEscalateOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("documents");
  const view: View = tab === "resolved" ? "resolved" : "open";
  const [openCursor, setOpenCursor] = useState<string | null>(initialCursor);
  // Resync when the server hands down a fresh page (router.refresh(), a new resolve elsewhere): React's
  // "adjust state while rendering" pattern, so SSR markup and the first client render stay identical (no effect flash).
  const [syncedInitial, setSyncedInitial] = useState(initialRows);
  if (syncedInitial !== initialRows) {
    setSyncedInitial(initialRows);
    setRows(initialRows);
    setOpenCursor(initialCursor);
  }
  const [resolved, setResolved] = useState<ResolvedRow[] | null>(null);
  const [resolvedCursor, setResolvedCursor] = useState<string | null>(null);
  const [paging, setPaging] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [reopenTarget, setReopenTarget] = useState<ResolvedRow | null>(null);
  const [reopening, setReopening] = useState(false);

  // One page (25) at a time: the open queue is no longer capped at 200 rows.
  async function loadPage(scope: View, cursor: string | null, replace = false) {
    if (paging) return;
    setPaging(true);
    setPageError(null);
    try {
      const res = await fetch(`/api/super-admin/moderation?scope=${scope}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { cache: "no-store" });
      if (handleSessionExpired(res.status)) return;
      if (!res.ok) throw new Error("bad status");
      const j = (await res.json()) as { rows: unknown[]; nextCursor: string | null };
      if (scope === "open") {
        const incoming = j.rows as QueueRow[];
        setRows((r) => (replace ? incoming : [...r, ...incoming.filter((n) => !r.some((x) => x.id === n.id))]));
        setOpenCursor(j.nextCursor);
      } else {
        const incoming = j.rows as ResolvedRow[];
        setResolved((r) => (replace || !r ? incoming : [...r, ...incoming.filter((n) => !r.some((x) => x.id === n.id))]));
        setResolvedCursor(j.nextCursor);
      }
    } catch {
      setPageError("Could not load more items. Check your connection and try again.");
    } finally {
      setPaging(false);
    }
  }

  function showTab(t: Tab) {
    setTab(t);
    setPageError(null);
    if (t === "resolved" && resolved === null) void loadPage("resolved", null, true);
  }

  async function reopen() {
    if (!reopenTarget || reopening) return;
    const target = reopenTarget;
    setReopening(true);
    try {
      const res = await fetch(`/api/super-admin/moderation/${target.id}/reopen`, { method: "POST" });
      if (handleSessionExpired(res.status)) return;
      const body = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) {
        toast.error(body?.message ?? "Could not reopen this item. Please try again.");
        if (res.status === 409) setResolved((r) => r?.filter((x) => x.id !== target.id) ?? r);
      } else {
        setResolved((r) => r?.filter((x) => x.id !== target.id) ?? r);
        toast.success("Item reopened and returned to the open queue.");
        void loadPage("open", null, true);
        router.refresh();
      }
    } catch {
      toast.error(MODERATION_NETWORK_MESSAGE);
    } finally {
      setReopening(false);
      setReopenTarget(null);
    }
  }

  const loadDetail = useCallback(async (row: QueueRow) => {
    setDetail(null);
    setDetailState("loading");
    try {
      const res = await fetch(`/api/super-admin/moderation/${row.id}`, { cache: "no-store" });
      if (handleSessionExpired(res.status)) { setDetailState("error"); return; }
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
    setEscalateOpen(false);
  }

  async function act(action: "approve" | "reject" | "acknowledge" | "dismiss" | "escalate") {
    if (!reviewing || busy !== null) return; // no double submit
    const target = reviewing;
    setBusy(action);
    setActionError(null);
    try {
      const res = await stepUpFetch(`/api/super-admin/moderation/${target.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason: action === "reject" ? reason.trim() : undefined }),
      });
      if (handleSessionExpired(res.status)) return;
      const body = (await res.json().catch(() => null)) as { message?: string; error?: string; warnings?: string[] } | null;
      const out = moderationOutcome(res, body, action);
      if (out.kind === "invalid_reason") {
        setReasonError(out.reasonError);
      } else if (out.kind === "failure") {
        setActionError(out.message);
        toast.error(out.toast);
      } else {
        setRows((r) => r.filter((x) => x.id !== target.id));
        setResolved(null); // the Resolved tab reloads next time it is opened so this item shows up there
        closeReview();
        if (out.kind === "success") toast.success(out.toast);
        else toast.info(out.toast);
        router.refresh();
      }
    } catch {
      setActionError(MODERATION_NETWORK_MESSAGE);
      toast.error(MODERATION_NETWORK_MESSAGE);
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
        enableSorting: false,
        cell: ({ row }) =>
          row.original.contentType === "chat_response" ? (
            <div className="flex max-w-[14rem] flex-col items-start gap-1">
              <Badge variant="outline">{TYPE_LABEL[row.original.contentType]}</Badge>
              <span className="line-clamp-2 break-words text-sm">{row.original.snippet ? row.original.snippet : "Flagged chatbot response"}{row.original.snippet && row.original.snippet.length >= 300 ? "…" : ""}</span>
              <Button variant="link" className="h-auto min-h-11 p-0" onClick={() => openReview(row.original)} aria-label={`View full flagged response from ${row.original.tenantName}`}>
                View full
              </Button>
            </div>
          ) : (
            <div className="flex max-w-[13rem] flex-col items-start gap-1">
              <Badge variant="outline">{TYPE_LABEL[row.original.contentType]}</Badge>
              <span className="block max-w-full truncate text-sm font-medium" title={row.original.title ?? TYPE_LABEL[row.original.contentType]}>{row.original.title ?? TYPE_LABEL[row.original.contentType]}</span>
            </div>
          ),
      },
      {
        id: "tenant",
        header: "Tenant",
        accessorFn: (r) => r.tenantName,
        cell: ({ row }) => <span className="block max-w-[10rem] truncate font-medium" title={row.original.tenantName}>{row.original.tenantName}</span>,
      },
      {
        id: "reason",
        header: "Flagged reason",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="block max-w-[10rem] truncate text-sm text-muted-foreground" title={row.original.reason}>
            {row.original.reason}
          </span>
        ),
      },
      {
        id: "date",
        header: "Submitted",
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

  const resolvedColumns: ColumnDef<ResolvedRow, unknown>[] = [
    { id: "type", header: "Content", cell: ({ row }) => <Badge variant="outline">{TYPE_LABEL[row.original.contentType]}</Badge> },
    { id: "tenant", header: "Tenant", accessorFn: (r) => r.tenantName, cell: ({ row }) => <span className="block max-w-[10rem] truncate font-medium" title={row.original.tenantName}>{row.original.tenantName}</span> },
    { id: "outcome", header: "Outcome", accessorFn: (r) => r.status, cell: ({ row }) => <Badge variant="secondary">{RESOLVED_LABEL[row.original.status]}</Badge> },
    { id: "when", header: "Resolved", accessorFn: (r) => r.resolvedAt, cell: ({ row }) => <span className="whitespace-nowrap text-sm">{formatDate(row.original.resolvedAt)}</span> },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      enableSorting: false,
      meta: { className: "text-right" },
      cell: ({ row }) =>
        row.original.reopenable ? (
          <Button variant="outline" className="min-h-11 min-w-11 px-4" onClick={() => setReopenTarget(row.original)} aria-label={`Reopen ${TYPE_LABEL[row.original.contentType]} from ${row.original.tenantName}`}>
            Reopen
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">Documents cannot be reopened</span>
        ),
    },
  ];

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
      <div role="tablist" aria-label="Queue view" className="inline-flex max-w-full flex-wrap gap-1 self-start rounded-xl bg-muted p-1">
        {(["documents", "chat", "case_study", "resolved"] as const).map((t) => {
          const n = t === "resolved" ? null : rows.filter((r) => r.contentType === TAB_TYPE[t]).length;
          return (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={cn("min-h-11 cursor-pointer rounded-lg px-4 text-sm font-medium outline-none transition-[background-color,box-shadow,color] duration-150 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none sm:min-h-9", tab === t ? "bg-card text-foreground shadow-sm ring-1 ring-foreground/10" : "text-muted-foreground hover:text-foreground")} onClick={() => showTab(t)}>
              {TAB_LABEL[t]}{n !== null && n > 0 ? ` (${n}${openCursor ? "+" : ""})` : ""}
            </button>
          );
        })}
      </div>
      {view === "open" ? (
        <DataTable<QueueRow>
          columns={columns}
          data={rows.filter((r) => tab !== "resolved" && r.contentType === TAB_TYPE[tab])}
          getRowId={(r) => r.id}
          emptyState={{ icon: ShieldCheck, title: tab === "chat" ? "No chat anomalies" : tab === "documents" ? "No documents pending review" : "No case studies flagged", description: openCursor ? "None on the pages loaded so far. Use Load more to check older items." : "Flagged content will appear here." }}
        />
      ) : resolved === null ? (
        <div className="space-y-2" role="status" aria-label="Loading resolved items">
          <ShimmeringSkeleton className="h-10 w-full" />
          <ShimmeringSkeleton className="h-10 w-full" />
          <ShimmeringSkeleton className="h-10 w-3/4" />
        </div>
      ) : (
        <DataTable<ResolvedRow>
          columns={resolvedColumns}
          data={resolved}
          getRowId={(r) => r.id}
          emptyState={{ icon: ShieldCheck, title: "Nothing resolved yet", description: "Items you approve, reject, acknowledge or dismiss will appear here." }}
        />
      )}
      {pageError && (
        <p role="alert" className="text-sm text-destructive">
          {pageError}
        </p>
      )}
      {(view === "open" ? openCursor : resolvedCursor) && (
        <div className="flex justify-center">
          <Button variant="outline" className="min-h-11 px-6" disabled={paging} onClick={() => void loadPage(view, view === "open" ? openCursor : resolvedCursor)}>
            {paging && <Spinner />}
            {paging ? "Loading…" : "Load more"}
          </Button>
        </div>
      )}

      <AlertDialog open={reopenTarget !== null} onOpenChange={(o) => (o || reopening ? undefined : setReopenTarget(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reopen this item?</AlertDialogTitle>
            <AlertDialogDescription>
              It returns to the open queue as flagged so it can be reviewed again, and the reopen is recorded in the audit log. {reopenTarget?.status === "acknowledged" ? "A tenant escalation made earlier is not undone." : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 px-5">Cancel</AlertDialogCancel>
            <Button className="min-h-11 px-5" disabled={reopening} onClick={() => void reopen()}>
              {reopening && <Spinner />}
              Reopen item
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={reviewing !== null} onOpenChange={(o) => (o ? undefined : closeReview())}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl max-lg:top-0 max-lg:left-0 max-lg:h-dvh max-lg:max-h-dvh max-lg:w-full max-lg:max-w-none max-lg:translate-x-0 max-lg:translate-y-0 max-lg:content-start max-lg:rounded-none">
          <DialogHeader>
            <DialogTitle className="break-words font-heading">
              {reviewing ? `${TYPE_LABEL[reviewing.contentType]} - ${reviewing.tenantName}` : "Review"}
            </DialogTitle>
            <DialogDescription className="break-words">
              Flag reason: {reviewing?.reason}
              {reviewing && (
                <>
                  {" "}
                  <Link href={`/super-admin/tenants/${reviewing.tenantId}`} className="underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                    Open tenant
                  </Link>
                </>
              )}
            </DialogDescription>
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
                <Button variant="destructive" className="min-h-11 px-5" disabled={busy !== null || detailState === "loading"} onClick={() => setRejectOpen(true)}>
                  Reject
                </Button>
                <Button className="min-h-11 px-5" disabled={busy !== null || detailState === "loading"} onClick={() => void act("approve")}>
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
                {reviewing?.contentType === "chat_response" && (
                  <Button variant="destructive" className="min-h-11 px-5" disabled={busy !== null || detailState === "loading"} onClick={() => setEscalateOpen(true)}>
                    {busy === "escalate" && <Spinner />}
                    Escalate tenant
                  </Button>
                )}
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
          {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 px-5">Cancel</AlertDialogCancel>
            <Button variant="destructive" className="min-h-11 px-5" disabled={busy === "reject"} onClick={confirmReject}>
              {busy === "reject" && <Spinner />}
              Reject document
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={escalateOpen} onOpenChange={setEscalateOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Escalate this tenant?</AlertDialogTitle>
            <AlertDialogDescription>The tenant is flagged for follow-up and this item is closed as acknowledged.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 px-5">Cancel</AlertDialogCancel>
            <Button variant="destructive" className="min-h-11 px-5" disabled={busy === "escalate"} onClick={() => { setEscalateOpen(false); void act("escalate"); }}>
              {busy === "escalate" && <Spinner />}
              Escalate tenant
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
