"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertCircle, ExternalLink, FileText, Globe, Loader2, Lock, RotateCw, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { DataTable } from "@/components/dashboard/DataTable";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { FileDrop } from "@/components/dashboard/ui/FileDrop";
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
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { reinsertByCreatedAtDesc } from "@/lib/ai/client-feedback-qa11d";
import { cn } from "@/lib/utils";
import { PLAN_LIMITS, mbText } from "@/lib/rag/constants";
import type { DocumentRowDTO } from "@/lib/rag/documents-view";
import { AUDIENCE_LABELS, type DocumentAudience } from "@/lib/rag/audience";
import { DOCUMENT_STATUS_META, PENDING_REVIEW_NOTE, REPLACE_TIP } from "@/lib/rag/status-meta";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const POLL_MS = 4000;
const POLL_MAX_MS = 15_000; // polling backs off while a document stays in processing
const MAX_UPLOAD_BYTES = PLAN_LIMITS.business.maxBytes; // the server enforces the exact per-plan cap
const ACCEPT = ".pdf,.doc,.docx,.txt,.csv,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/csv"; // hidden re-upload input
const mb = (n: number) => `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
const dateFormatter = (timeZone: string) => {
  const f = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone });
  // an unparseable ISO string must not throw RangeError and blank the table
  return { format: (d: Date) => (Number.isNaN(d.getTime()) ? "Date unavailable" : f.format(d)) };
};

interface Api {
  busyId: string | null;
  onRetry: (d: DocumentRowDTO) => void;
  onDelete: (d: DocumentRowDTO) => void;
  onReupload: () => void;
  /** F-2703 */
  onAudience: (d: DocumentRowDTO, audience: DocumentAudience) => void;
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
    <div className="w-52 max-w-full space-y-1.5 pt-0.5">
      <Progress value={value} aria-label={`Processing progress: ${label}`} className="h-2 rounded-full overflow-hidden bg-muted/60" />
      <div className="flex items-center justify-between text-xs tabular-nums text-muted-foreground font-mono" aria-live="polite">
        <span>{label}</span>
        <span className="font-semibold text-foreground/80">{value}%</span>
      </div>
    </div>
  );
}

function StatusCell({ d }: { d: DocumentRowDTO }) {
  const [expanded, setExpanded] = useState(false);
  const meta = DOCUMENT_STATUS_META[d.status];
  const Icon = meta.icon;
  const api = useContext(ApiContext)!;
  return (
    <div className="flex min-w-0 flex-col items-start gap-1 py-2">
      <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium shadow-2xs border border-current/15", meta.className)}>
        <Icon className={cn("size-3.5", meta.iconClassName, meta.spin && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
        {meta.label}
      </span>
      {d.status === "processing" && <ProcessingProgress d={d} />}
      {d.status === "pending_review" && <p className="max-w-64 text-xs text-muted-foreground leading-relaxed">{PENDING_REVIEW_NOTE}</p>}
      {d.status === "flagged" && (
        <p className="max-w-64 text-xs text-muted-foreground leading-relaxed">Flagged by the automated safety scan; awaiting platform review.</p>
      )}
      {d.status === "failed" && (
        <p className="max-w-64 text-xs text-destructive/90 leading-relaxed">{d.failureReason ?? "Processing failed."}</p>
      )}
      {d.status === "rejected" && (
        <div className="max-w-64 text-xs text-muted-foreground">
          <p id={`reason-${d.id}`} className={cn(!expanded && "line-clamp-2", "leading-relaxed")}>
            {d.rejectionReason ?? "No reason was recorded."}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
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
            <Button type="button" variant="outline" size="sm" onClick={api.onReupload} className={cn("min-h-[44px] rounded-lg shadow-2xs", FOCUS_RING)}>
              Re-upload corrected version
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// F-2703: who may see answers drawn from this document. "Staff only" documents are never used for customers.
function AudienceCell({ d }: { d: DocumentRowDTO }) {
  const api = useContext(ApiContext)!;
  const id = `audience-${d.id}`;
  return (
    <div className="py-2">
      <label htmlFor={id} className="sr-only">
        Who sees answers from {d.fileName}
      </label>
      <select
        id={id}
        value={d.audience}
        onChange={(e) => api.onAudience(d, e.target.value as DocumentAudience)}
        disabled={api.busyId === d.id}
        className={cn(
          "min-h-11 rounded-lg border border-input/80 bg-background/80 px-3 text-xs font-medium text-foreground shadow-2xs transition-all duration-150 motion-reduce:transition-none hover:border-input focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
          FOCUS_RING
        )}
      >
        <option value="customer">{AUDIENCE_LABELS.customer}</option>
        <option value="staff">{AUDIENCE_LABELS.staff}</option>
      </select>
    </div>
  );
}

function RowActions({ d }: { d: DocumentRowDTO }) {
  const api = useContext(ApiContext)!;
  const busy = api.busyId === d.id;
  const processing = d.status === "processing";
  return (
    <div className="flex items-center justify-end gap-1.5">
      {(d.status === "failed" || d.needsReindex) && (
        <Button
          type="button"
          variant="outline"
          size="touch"
          aria-disabled={busy || undefined}
          aria-busy={busy || undefined}
          onClick={() => !busy && api.onRetry(d)}
          className={cn(
            "rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none",
            FOCUS_RING,
            busy && "cursor-wait opacity-70"
          )}
        >
          {busy ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RotateCw className="size-4" aria-hidden="true" />}
          {d.needsReindex ? "Re-index" : "Retry"}
        </Button>
      )}
      {d.status !== "processing" && d.status !== "failed" && (
        <a
          href={`/api/dashboard/ai/documents/${d.id}/download`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open original of ${d.fileName}`}
          className={cn(
            "inline-flex size-11 items-center justify-center rounded-lg border border-border/60 bg-background/60 text-muted-foreground shadow-2xs hover:bg-muted/80 hover:text-foreground active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none",
            FOCUS_RING
          )}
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
                className={cn("inline-flex size-11 cursor-not-allowed items-center justify-center rounded-lg border border-border/40 text-muted-foreground opacity-50", FOCUS_RING)}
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
          className={cn(
            "rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none",
            FOCUS_RING
          )}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

export function makeDocumentColumns(timeZone: string): ColumnDef<DocumentRowDTO, unknown>[] {
  const dateFmt = dateFormatter(timeZone);
  return [
    {
      accessorKey: "fileName",
      header: "File name",
      cell: ({ row }) => (
        <span className="flex min-w-0 items-center gap-3 font-medium">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-ink shadow-2xs">
            <FileText className="size-4" aria-hidden="true" />
          </span>
          <span className="truncate text-sm text-foreground" title={row.original.fileName}>
            {row.original.fileName}
          </span>
        </span>
      ),
    },
    {
      accessorKey: "createdAt",
      header: "Uploaded",
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums text-muted-foreground">
          {dateFmt.format(new Date(row.original.createdAt))}
        </span>
      ),
    },
    { id: "status", header: "Status", enableSorting: false, cell: ({ row }) => <StatusCell d={row.original} /> },
    {
      id: "chunks",
      header: "Chunks",
      meta: { numeric: true },
      cell: ({ row }) => (
        <span className="font-mono text-xs tabular-nums text-foreground/80">
          {row.original.chunkCount === null ? "—" : row.original.chunkCount}
        </span>
      ),
    },
    { id: "audience", header: "Who sees answers", enableSorting: false, cell: ({ row }) => <AudienceCell d={row.original} /> },
    { id: "actions", header: () => <span className="sr-only">Actions</span>, enableSorting: false, cell: ({ row }) => <RowActions d={row.original} /> },
  ];
}
export const documentColumns = makeDocumentColumns("UTC");

type UploadState = { phase: "idle" } | { phase: "uploading"; pct: number; name: string; size: number };

export function DocumentsClient({ timeZone = "UTC" }: { timeZone?: string } = {}) {
  const columns = useMemo(() => makeDocumentColumns(timeZone), [timeZone]);
  const [rows, setRows] = useState<DocumentRowDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [upload, setUpload] = useState<UploadState>({ phase: "idle" });
  // F-2703: the owner must choose who may see answers from a NEW document before uploading (no silent default).
  const [audience, setAudience] = useState<DocumentAudience | null>(null);
  const [quota, setQuota] = useState<{ used: number; cap: number } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DocumentRowDTO | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inflight = useRef(new Set<string>());
  const xhrRef = useRef<XMLHttpRequest | null>(null);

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

  // Leaving mid-upload would silently drop the file: ask the browser to confirm.
  useEffect(() => {
    if (!uploading) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [uploading]);

  const startUpload = useCallback(
    (file: File) => {
      if (uploading) return;
      if (audience === null) {
        toast.error("First choose who this document is for: customers, or staff only.");
        return;
      }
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
      form.append("audience", audience);
      const xhr = new XMLHttpRequest();
      setUpload({ phase: "uploading", pct: 0, name: file.name, size: file.size });
      xhrRef.current = xhr;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) setUpload({ phase: "uploading", pct: Math.round((e.loaded / e.total) * 100), name: file.name, size: file.size });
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
      xhr.onabort = () => {
        setUpload({ phase: "idle" });
        toast.message("Upload cancelled.");
      };
      xhr.onerror = () => {
        setUpload({ phase: "idle" });
        toast.error("Upload failed — check your connection and try again");
      };
      // A server that never answers must not leave the zone stuck on "100%" forever.
      xhr.timeout = 180_000;
      xhr.ontimeout = () => {
        setUpload({ phase: "idle" });
        toast.error("The upload took too long. Check your connection and try again.");
      };
      xhr.open("POST", "/api/dashboard/ai/documents");
      xhr.send(form);
    },
    [uploading, audience, quota, load, loadQuota],
  );

  const api = useMemo<Api>(
    () => ({
      busyId,
      onReupload: () => inputRef.current?.click(),
      onDelete: (d) => setPendingDelete(d),
      onAudience: async (d, next) => {
        if (next === d.audience) return;
        const before = d.audience;
        setRows((prev) => prev.map((r) => (r.id === d.id ? { ...r, audience: next } : r)));
        try {
          const res = await fetch(`/api/dashboard/ai/documents/${d.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ audience: next }) });
          if (!res.ok) throw parseApiError(await res.json().catch(() => null));
          toast.success(next === "staff" ? "This document is now staff only. Customers will no longer get answers from it." : "Customers can now get answers from this document.");
        } catch (err) {
          setRows((prev) => prev.map((r) => (r.id === d.id ? { ...r, audience: before } : r)));
          toast.error(apiErrorMessage(err, "Couldn't change who can see this document."));
        }
      },
      onRetry: async (d) => {
        if (inflight.current.has(d.id)) return; // synchronous guard: state-based busy lags one render
        inflight.current.add(d.id);
        setBusyId(d.id);
        try {
          const res = await fetch(`/api/dashboard/ai/documents/${d.id}/${d.needsReindex ? "reindex" : "retry"}`, { method: "POST" });
          if (!res.ok) throw parseApiError(await res.json().catch(() => null));
          toast.success(d.needsReindex ? "Re-indexing with the current model. It will answer questions again when done." : "Retrying. Processing resumes where it stopped.");
          await load(true);
        } catch (err) {
          // A network TypeError ("Failed to fetch") must never reach the user: apiErrorMessage swaps in the fallback.
          toast.error(apiErrorMessage(err, "Couldn't retry. Check your connection and try again."));
        } finally {
          inflight.current.delete(d.id);
          setBusyId((cur) => (cur === d.id ? null : cur));
        }
      },
    }),
    [busyId, load],
  );

  async function confirmDelete() {
    const d = pendingDelete;
    setPendingDelete(null);
    if (!d || inflight.current.has(d.id)) return;
    inflight.current.add(d.id);
    setBusyId(d.id);
    setRows((prev) => prev.filter((r) => r.id !== d.id)); // optimistic; the exact row is put back if the server refuses
    try {
      const res = await fetch(`/api/dashboard/ai/documents/${d.id}`, { method: "DELETE" });
      if (!res.ok) throw parseApiError(await res.json().catch(() => null));
      toast.success("Document deleted. It is no longer used by the chatbot.");
      void loadQuota();
    } catch (err) {
      // Rollback restores the row even when it came from a later page (a page-1 reload would not).
      setRows((prev) => reinsertByCreatedAtDesc(prev, d));
      toast.error(apiErrorMessage(err, "Couldn't delete. Check your connection and try again."));
      void load(true);
    } finally {
      inflight.current.delete(d.id);
      setBusyId((cur) => (cur === d.id ? null : cur));
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {atCap ? (
        <div role="alert" className="flex items-start gap-3.5 rounded-xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-foreground shadow-2xs backdrop-blur-xs">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <AlertCircle className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <h4 className="font-semibold text-destructive">Storage Cap Reached</h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Storage limit reached ({mb(quota!.used)}/{mb(quota!.cap)}) &mdash; upgrade your plan or remove unused files to continue
            </p>
          </div>
        </div>
      ) : (
        <fieldset className="rounded-xl border border-border/80 bg-card/60 p-5 shadow-2xs backdrop-blur-xs transition-colors duration-150 motion-reduce:transition-none">
          <legend className="px-1.5 text-sm font-semibold tracking-tight text-foreground">
            Who is this document for? (required)
          </legend>
          <p className="mb-4 text-xs text-muted-foreground leading-relaxed">
            Answers drawn from a document can be shown to every visitor of your store. Choose staff only for anything private, such as price lists with margins or internal procedures.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(["customer", "staff"] as const).map((a) => {
              const selected = audience === a;
              const Icon = a === "customer" ? Globe : Lock;
              return (
                <label
                  key={a}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-start gap-3.5 rounded-xl border p-4 transition-all duration-150 motion-reduce:transition-none select-none",
                    selected
                      ? "border-primary/60 bg-primary/5 shadow-2xs ring-1 ring-primary/30"
                      : "border-border/70 bg-card/40 hover:border-border hover:bg-muted/30",
                    uploading && "cursor-not-allowed opacity-60"
                  )}
                >
                  <div className="pt-0.5">
                    <input
                      type="radio"
                      name="document-audience"
                      value={a}
                      aria-label={AUDIENCE_LABELS[a]}
                      checked={selected}
                      onChange={() => setAudience(a)}
                      disabled={uploading}
                      className={cn("size-4 accent-primary text-primary focus:ring-primary", FOCUS_RING)}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <Icon className={cn("size-4 shrink-0", selected ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
                      <span className="text-sm font-medium text-foreground">{AUDIENCE_LABELS[a]}</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-normal">
                      {a === "customer"
                        ? "Public answers · Shown to store shoppers in chat responses."
                        : "Internal procedures & pricing · Strictly hidden from customers."}
                    </p>
                  </div>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      {!atCap && (
        <FileDrop
          label="Upload a document"
          accept=".pdf,.doc,.docx,.txt,.csv"
          maxBytes={MAX_UPLOAD_BYTES}
          multiple={false}
          disabled={uploading || audience === null}
          hint={`Your plan sets the exact size limit. ${REPLACE_TIP}`}
          files={upload.phase === "uploading" ? [{ id: "upload", name: upload.name, size: upload.size, progress: upload.pct, status: "uploading" }] : []}
          onAdd={(accepted) => startUpload(accepted[0])}
          onRemove={() => xhrRef.current?.abort()}
        />
      )}
      {upload.phase === "uploading" && upload.pct >= 100 && (
        <p role="status" className="text-sm text-muted-foreground">Upload complete. Saving, this can take a moment…</p>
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

      {loadError ? (
        <ListErrorPanel noun="documents" onRetry={() => load()} />
      ) : (
        <ApiContext.Provider value={api}>
          <div aria-busy={loading || anyProcessing || undefined}>
          <DataTable
            columns={columns}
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
            <Button
              type="button"
              variant="outline"
              size="touch"
              disabled={loadingMore}
              aria-busy={loadingMore || undefined}
              onClick={() => void loadMore()}
              className={cn("self-center rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none", FOCUS_RING)}
            >
              {loadingMore ? "Loading..." : "Load more documents"}
            </Button>
          )}
        </ApiContext.Provider>
      )}

      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent className="rounded-2xl border border-border/80 bg-card/95 p-6 shadow-xl backdrop-blur-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-semibold tracking-tight">Delete this document?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground leading-relaxed">
              <span className="font-medium text-foreground">{pendingDelete?.fileName}</span> &mdash; its content will be removed from the chatbot&apos;s knowledge base immediately.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-3">
            <AlertDialogCancel className="min-h-11 rounded-lg border-border/80 shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => void confirmDelete()}
              className="min-h-11 rounded-lg shadow-2xs active:scale-95 transition-all duration-150 motion-reduce:transition-none motion-reduce:transform-none"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
