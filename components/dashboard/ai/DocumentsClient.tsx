"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertCircle, ExternalLink, FileText, Loader2, RotateCw, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { DataTable } from "@/components/shared/DataTable";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { PLAN_LIMITS, mbText } from "@/lib/rag/constants";
import type { DocumentRowDTO } from "@/lib/rag/documents-view";
import { DOCUMENT_STATUS_META, PENDING_REVIEW_NOTE, REPLACE_TIP } from "@/lib/rag/status-meta";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const POLL_MS = 4000;
const POLL_MAX_MS = 15_000; // polling backs off while a document stays in processing
const MAX_UPLOAD_BYTES = PLAN_LIMITS.business.maxBytes; // the server enforces the exact per-plan cap
const ACCEPT = ".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const mb = (n: number) => `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
const dateFmt = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

interface Api {
  busyId: string | null;
  onRetry: (d: DocumentRowDTO) => void;
  onDelete: (d: DocumentRowDTO) => void;
  onReupload: () => void;
}
const ApiContext = createContext<Api | null>(null);
/** Exposed for server-render tests of every row state. */
export const documentsTableParts = { ApiContext };

function ProcessingProgress({ d }: { d: DocumentRowDTO }) {
  // Real numbers from the pipeline: pages extracted+chunked first, then chunks embedded.
  const extracting = d.pagesTotal !== null && d.pagesDone < d.pagesTotal;
  const value = extracting
    ? Math.round((d.pagesDone / Math.max(1, d.pagesTotal ?? 1)) * 50)
    : d.chunksStored > 0
      ? 50 + Math.round((d.chunksEmbedded / d.chunksStored) * 50)
      : 0;
  const label = extracting
    ? `Reading page ${d.pagesDone} of ${d.pagesTotal}`
    : d.chunksStored > 0
      ? `Indexing ${d.chunksEmbedded} of ${d.chunksStored} sections`
      : "Starting";
  return (
    <div className="w-48 max-w-full">
      <Progress value={value} aria-label={`Processing progress: ${label}`} />
      <p className="mt-1 text-xs tabular-nums text-muted-foreground" aria-live="polite">
        {label}
      </p>
    </div>
  );
}

function StatusCell({ d }: { d: DocumentRowDTO }) {
  const [expanded, setExpanded] = useState(false);
  const meta = DOCUMENT_STATUS_META[d.status];
  const Icon = meta.icon;
  const api = useContext(ApiContext)!;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium", meta.className)}>
        <Icon className={cn("size-3.5", meta.iconClassName, meta.spin && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
        {meta.label}
      </span>
      {d.status === "processing" && <ProcessingProgress d={d} />}
      {d.status === "pending_review" && <p className="max-w-64 text-xs text-muted-foreground">{PENDING_REVIEW_NOTE}</p>}
      {d.status === "flagged" && (
        <p className="max-w-64 text-xs text-muted-foreground">Flagged by the automated safety scan; awaiting platform review.</p>
      )}
      {d.status === "failed" && (
        <p className="max-w-64 text-xs text-muted-foreground">{d.failureReason ?? "Processing failed."}</p>
      )}
      {d.status === "rejected" && (
        <div className="max-w-64 text-xs text-muted-foreground">
          <p id={`reason-${d.id}`} className={cn(!expanded && "line-clamp-2")}>
            {d.rejectionReason ?? "No reason was recorded."}
          </p>
          <div className="mt-1 flex flex-wrap gap-1">
            {(d.rejectionReason?.length ?? 0) > 80 && (
              <Button
                type="button"
                variant="link"
                size="sm"
                aria-expanded={expanded}
                aria-controls={`reason-${d.id}`}
                onClick={() => setExpanded((v) => !v)}
                className={cn("h-auto min-h-[44px] px-0 text-xs", FOCUS_RING)}
              >
                {expanded ? "Hide full reason" : "View full reason"}
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={api.onReupload} className={cn("min-h-[44px]", FOCUS_RING)}>
              Re-upload corrected version
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function RowActions({ d }: { d: DocumentRowDTO }) {
  const api = useContext(ApiContext)!;
  const busy = api.busyId === d.id;
  const processing = d.status === "processing";
  return (
    <div className="flex items-center justify-end gap-1">
      {d.status === "failed" && (
        <Button
          type="button"
          variant="outline"
          size="touch"
          aria-disabled={busy || undefined}
          aria-busy={busy || undefined}
          onClick={() => !busy && api.onRetry(d)}
          className={cn(FOCUS_RING, busy && "cursor-wait opacity-70")}
        >
          {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RotateCw className="size-4" aria-hidden="true" />}
          Retry
        </Button>
      )}
      {d.status !== "processing" && d.status !== "failed" && (
        <a
          href={`/api/dashboard/ai/documents/${d.id}/download`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open original of ${d.fileName}`}
          className={cn("inline-flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground", FOCUS_RING)}
        >
          <ExternalLink className="size-4" aria-hidden="true" />
        </a>
      )}
      {processing ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                tabIndex={0}
                role="button"
                aria-disabled="true"
                aria-label={`Delete ${d.fileName} (unavailable: Cannot delete while processing)`}
                className={cn("inline-flex size-11 cursor-not-allowed items-center justify-center rounded-md text-muted-foreground opacity-50", FOCUS_RING)}
              />
            }
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Cannot delete while processing</TooltipContent>
        </Tooltip>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="touch-icon"
          aria-label={`Delete ${d.fileName}`}
          onClick={() => api.onDelete(d)}
          className={cn("text-destructive hover:text-destructive", FOCUS_RING)}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

export const documentColumns: ColumnDef<DocumentRowDTO, unknown>[] = [
  {
    accessorKey: "fileName",
    header: "File name",
    cell: ({ row }) => (
      <span className="flex min-w-0 items-center gap-2 font-medium">
        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="truncate" title={row.original.fileName}>
          {row.original.fileName}
        </span>
      </span>
    ),
  },
  { accessorKey: "createdAt", header: "Uploaded", cell: ({ row }) => dateFmt.format(new Date(row.original.createdAt)) },
  { id: "status", header: "Status", enableSorting: false, cell: ({ row }) => <StatusCell d={row.original} /> },
  {
    id: "chunks",
    header: "Chunks",
    meta: { numeric: true },
    cell: ({ row }) => (row.original.chunkCount === null ? "—" : row.original.chunkCount),
  },
  { id: "actions", header: () => <span className="sr-only">Actions</span>, enableSorting: false, cell: ({ row }) => <RowActions d={row.original} /> },
];

type UploadState = { phase: "idle" } | { phase: "uploading"; pct: number; name: string };

export function DocumentsClient() {
  const [rows, setRows] = useState<DocumentRowDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [upload, setUpload] = useState<UploadState>({ phase: "idle" });
  const [dragOver, setDragOver] = useState(false);
  const [quota, setQuota] = useState<{ used: number; cap: number } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DocumentRowDTO | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Page 1 refresh. Rows already loaded from later pages are kept; page-1 rows are replaced by id.
  const load = useCallback(async (silent = false) => {
    try {
      const res = await fetch("/api/dashboard/ai/documents", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { documents: DocumentRowDTO[]; nextCursor: string | null };
      setRows((prev) => {
        const fresh = new Set(body.documents.map((r) => r.id));
        const oldestFresh = body.documents[body.documents.length - 1]?.createdAt ?? "";
        return [...body.documents, ...prev.filter((r) => !fresh.has(r.id) && r.createdAt < oldestFresh)];
      });
      setNextCursor((prev) => (prev === null || !silent ? body.nextCursor : prev));
      setLoadError(false);
    } catch {
      if (!silent) setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(`/api/dashboard/ai/documents?cursor=${encodeURIComponent(nextCursor)}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const body = (await res.json()) as { documents: DocumentRowDTO[]; nextCursor: string | null };
      setRows((prev) => [...prev, ...body.documents.filter((d) => !prev.some((r) => r.id === d.id))]);
      setNextCursor(body.nextCursor);
    } catch {
      toast.error("Couldn't load more documents. Try again.");
    } finally {
      setLoadingMore(false);
    }
  }, [nextCursor, loadingMore]);

  const loadQuota = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/account/storage-usage", { cache: "no-store" });
      if (res.ok) {
        const b = (await res.json()) as { usedBytes: number; capBytes: number };
        setQuota({ used: b.usedBytes, cap: b.capBytes });
      }
    } catch {
      /* UX pre-check only; the server enforces the quota regardless */
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
      void loadQuota();
    }, 0);
    return () => clearTimeout(t);
  }, [load, loadQuota]);

  // Poll only while something is processing and the tab is visible.
  const anyProcessing = rows.some((r) => r.status === "processing");
  useEffect(() => {
    if (!anyProcessing) return;
    let delay = POLL_MS;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (document.visibilityState === "visible") void load(true);
      delay = Math.min(POLL_MAX_MS, Math.round(delay * 1.3));
      timer = setTimeout(tick, delay);
    };
    timer = setTimeout(tick, delay);
    return () => clearTimeout(timer);
  }, [anyProcessing, load]);

  const atCap = quota !== null && quota.used >= quota.cap;
  const uploading = upload.phase === "uploading";

  const startUpload = useCallback(
    (file: File) => {
      if (uploading) return;
      if (file.size > MAX_UPLOAD_BYTES) {
        toast.error(`Documents must be ${mbText(MAX_UPLOAD_BYTES)} or smaller.`);
        return;
      }
      if (quota && quota.used + file.size > quota.cap) {
        toast.error(`Storage limit reached (${mb(quota.used)}/${mb(quota.cap)}) — upgrade your plan or remove unused files to continue`);
        return;
      }
      const form = new FormData();
      form.append("file", file);
      const xhr = new XMLHttpRequest();
      setUpload({ phase: "uploading", pct: 0, name: file.name });
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) setUpload({ phase: "uploading", pct: Math.round((e.loaded / e.total) * 100), name: file.name });
      };
      xhr.onload = () => {
        setUpload({ phase: "idle" });
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch {
          /* not JSON */
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          toast.success("Uploaded. Processing has started.");
          void load(true);
          void loadQuota();
        } else if (xhr.status === 502) {
          toast.error("Upload failed — check your connection and try again");
        } else {
          toast.error(parseApiError(parsed).message);
        }
      };
      xhr.onerror = () => {
        setUpload({ phase: "idle" });
        toast.error("Upload failed — check your connection and try again");
      };
      xhr.open("POST", "/api/dashboard/ai/documents");
      xhr.send(form);
    },
    [uploading, quota, load, loadQuota],
  );

  const api = useMemo<Api>(
    () => ({
      busyId,
      onReupload: () => inputRef.current?.click(),
      onDelete: (d) => setPendingDelete(d),
      onRetry: async (d) => {
        setBusyId(d.id);
        try {
          const res = await fetch(`/api/dashboard/ai/documents/${d.id}/retry`, { method: "POST" });
          if (!res.ok) throw new Error(parseApiError(await res.json().catch(() => null)).message);
          toast.success("Retrying. Processing resumes where it stopped.");
          await load(true);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Couldn't retry — try again.");
        } finally {
          setBusyId(null);
        }
      },
    }),
    [busyId, load],
  );

  async function confirmDelete() {
    const d = pendingDelete;
    setPendingDelete(null);
    if (!d) return;
    setBusyId(d.id);
    setRows((prev) => prev.filter((r) => r.id !== d.id)); // optimistic; restored by the reload below if the server refuses
    try {
      const res = await fetch(`/api/dashboard/ai/documents/${d.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(parseApiError(await res.json().catch(() => null)).message);
      toast.success("Document deleted. It is no longer used by the chatbot.");
      void loadQuota();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't delete — try again.");
      void load(true);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {/* Upload zone: replaced by a determinate progress bar while a file is on its way to storage. */}
      {uploading ? (
        <div
          aria-busy="true"
          className="flex flex-col gap-3 rounded-lg border-2 border-dashed border-border bg-muted/30 p-8 text-center"
        >
          <p className="truncate text-sm font-medium">Uploading {upload.name}</p>
          <Progress value={upload.pct} aria-label="Upload progress" />
          <p className="text-xs tabular-nums text-muted-foreground" role="status">
            {upload.pct}%
          </p>
        </div>
      ) : atCap ? (
        <div role="alert" className="flex items-start gap-3 rounded-lg border-2 border-dashed border-destructive/40 bg-destructive/5 p-6 text-sm">
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden="true" />
          <p>
            Storage limit reached ({mb(quota!.used)}/{mb(quota!.cap)}) &mdash; upgrade your plan or remove unused files to continue
          </p>
        </div>
      ) : (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) startUpload(f);
          }}
          className={cn(
            "rounded-lg border-2 border-dashed p-8 text-center transition-colors motion-reduce:transition-none",
            dragOver ? "border-primary bg-primary/5" : "border-border bg-card/40",
          )}
        >
          <UploadCloud className="mx-auto mb-3 size-8 text-muted-foreground" aria-hidden="true" />
          <p className="text-sm font-medium">Drag a document here, or choose a file</p>
          <p className="mt-1 text-xs text-muted-foreground">PDF, DOC or DOCX, up to {mbText(MAX_UPLOAD_BYTES)} (your plan sets the exact limit)</p>
          <Button type="button" size="touch" className={cn("mt-4", FOCUS_RING)} onClick={() => inputRef.current?.click()}>
            Choose file
          </Button>
        </div>
      )}
      {/* Always mounted so "Re-upload corrected version" works even while the zone itself is swapped out. */}
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) startUpload(f);
        }}
      />
      <p className="-mt-3 text-xs text-muted-foreground">{REPLACE_TIP}</p>

      {loadError ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p>Couldn&apos;t load your documents.</p>
          <Button type="button" variant="outline" size="touch" onClick={() => void load()} className={FOCUS_RING}>
            Try again
          </Button>
        </div>
      ) : (
        <ApiContext.Provider value={api}>
          <div aria-busy={loading || anyProcessing || undefined}>
          <DataTable
            columns={documentColumns}
            data={rows}
            isLoading={loading}
            getRowId={(r) => r.id}
            emptyState={{
              icon: FileText,
              title: "No documents yet",
              description: "Upload your policies, product guides or FAQs so the chatbot can answer from your own content.",
            }}
          />
          </div>
          {nextCursor && (
            <Button type="button" variant="outline" size="touch" disabled={loadingMore} aria-busy={loadingMore || undefined} onClick={() => void loadMore()} className={cn("self-center", FOCUS_RING)}>
              {loadingMore ? "Loading..." : "Load more documents"}
            </Button>
          )}
        </ApiContext.Provider>
      )}

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this document?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.fileName} &mdash; its content will be removed from the chatbot&apos;s knowledge base immediately.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirmDelete()}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
