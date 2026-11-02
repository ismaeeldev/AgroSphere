"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { ClipboardList, ImageOff } from "lucide-react";
import { DataTable } from "@/components/shared/DataTable";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import type { DiagnosisLogRowDTO } from "@/lib/diagnosis/dashboard";

// Module 11.3 (SRS 3.12.1) - Diagnosis Log. Shared DataTable; filters (disease, date range, confidence level,
// outcome) are sent to the server and composed there with AND.
const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const PAGE_SIZE = 25;

const CONFIDENCE_ITEMS = [
  { value: "all", label: "Any confidence" },
  { value: "above", label: "Above threshold" },
  { value: "below", label: "Below threshold" },
];
const OUTCOME_ITEMS = [
  { value: "all", label: "Any outcome" },
  { value: "led_to_order", label: "Led to order" },
  { value: "no_order", label: "No order" },
];

function Thumb({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <div className="flex size-11 items-center justify-center rounded-md bg-muted text-muted-foreground" role="img" aria-label="Photo unavailable">
        <ImageOff className="size-4" aria-hidden="true" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed Cloudinary URL
    <img src={url} alt="Uploaded crop photo" width={44} height={44} loading="lazy" onError={() => setFailed(true)} className="size-11 rounded-md object-cover" />
  );
}

export function DiagnosisLogClient({ thresholdPercent }: { thresholdPercent: number }) {
  const [disease, setDisease] = useState("all");
  const [confidence, setConfidence] = useState("all");
  const [outcome, setOutcome] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<DiagnosisLogRowDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [diseaseOptions, setDiseaseOptions] = useState<string[]>([]);
  const latest = useRef(0);

  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    if (disease !== "all") p.set("disease", disease);
    if (confidence !== "all") p.set("confidence", confidence);
    if (outcome !== "all") p.set("outcome", outcome);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    p.set("page", String(page));
    p.set("pageSize", String(PAGE_SIZE));
    return p.toString();
  }, [disease, confidence, outcome, from, to, page]);

  const load = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard/ai/diagnosis-log?${queryString}`);
      const body = await res.json().catch(() => null);
      if (id !== latest.current) return;
      if (!res.ok) throw parseApiError(body);
      setRows(body.rows ?? []);
      setTotal(body.total ?? 0);
      setDiseaseOptions(body.diseaseOptions ?? []);
    } catch (err) {
      if (id === latest.current) toast.error(apiErrorMessage(err, "Could not load the diagnosis log - check your connection and try again."));
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const hasFilters = disease !== "all" || confidence !== "all" || outcome !== "all" || !!from || !!to;
  const resetPage = () => setPage(1);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const columns = useMemo<ColumnDef<DiagnosisLogRowDTO, unknown>[]>(
    () => [
      { id: "photo", header: "Photo", enableSorting: false, cell: ({ row }) => <Thumb url={row.original.thumbnailUrl} /> },
      {
        accessorKey: "createdAt",
        header: "Date",
        cell: ({ row }) => <span className="whitespace-nowrap text-muted-foreground">{dateFmt.format(new Date(row.original.createdAt))}</span>,
      },
      {
        accessorKey: "disease",
        header: "Detected disease",
        cell: ({ row }) =>
          row.original.status === "failed" ? (
            <span className="text-muted-foreground italic">Request failed</span>
          ) : (
            <span className="font-medium">{row.original.disease ?? "Not identified"}</span>
          ),
      },
      {
        id: "confidence",
        header: "Confidence",
        enableSorting: false,
        cell: ({ row }) => {
          const r = row.original;
          if (r.status === "failed") return <span className="text-muted-foreground">-</span>;
          const pct = r.confidencePercent == null ? "n/a" : `${r.confidencePercent}%`;
          return r.belowThreshold ? (
            <Badge className="gap-1.5 border-transparent bg-warning/20 text-foreground"><span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />{pct} (below {thresholdPercent}%)</Badge>
          ) : (
            <Badge className="gap-1.5 border-transparent bg-success/20 text-foreground"><span className="size-1.5 rounded-full bg-success" aria-hidden="true" />{pct}</Badge>
          );
        },
      },
      {
        id: "products",
        header: "Matched products",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.products.length > 0 ? (
            <span className="block max-w-[16rem] truncate">{row.original.products.map((p) => p.name).join(", ")}</span>
          ) : (
            <span className="text-muted-foreground italic">No match</span>
          ),
      },
      {
        id: "outcome",
        header: "Outcome",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.ledToOrder ? (
            <Badge className="gap-1.5 border-transparent bg-success/20 text-foreground"><span className="size-1.5 rounded-full bg-success" aria-hidden="true" />Led to order</Badge>
          ) : (
            <Badge className="border-transparent bg-muted text-foreground/70">No order</Badge>
          ),
      },
    ],
    [thresholdPercent],
  );

  return (
    <div className="flex min-w-0 max-w-7xl flex-col gap-4">
      <PageHeader
        title="Diagnosis Log"
        description="Every image diagnosis requested on your storefront, kept as the record of AI-driven advice."
        breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "AI", href: "/dashboard/ai/diagnosis" }, { label: "Diagnosis Log" }]}
        className="pb-0"
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6" role="group" aria-label="Diagnosis log filters">
        <div className="flex flex-col gap-1 lg:col-span-1">
          <span className="text-xs text-muted-foreground">Disease</span>
          <Select
            value={disease}
            onValueChange={(v) => { setDisease(v as string); resetPage(); }}
            items={[{ value: "all", label: "All diseases" }, ...diseaseOptions.map((d) => ({ value: d, label: d }))]}
          >
            <SelectTrigger aria-label="Disease filter" className={cn("min-h-11 w-full md:min-h-8", FOCUS_RING)}><SelectValue placeholder="All diseases" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All diseases</SelectItem>
              {diseaseOptions.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="diag-from" className="text-xs text-muted-foreground">From</label>
          <Input id="diag-from" type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); resetPage(); }} className={cn("min-h-11 md:min-h-8", FOCUS_RING)} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="diag-to" className="text-xs text-muted-foreground">To</label>
          <Input id="diag-to" type="date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); resetPage(); }} className={cn("min-h-11 md:min-h-8", FOCUS_RING)} />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Confidence</span>
          <Select value={confidence} onValueChange={(v) => { setConfidence(v as string); resetPage(); }} items={CONFIDENCE_ITEMS}>
            <SelectTrigger aria-label="Confidence level filter" className={cn("min-h-11 w-full md:min-h-8", FOCUS_RING)}><SelectValue placeholder="Any confidence" /></SelectTrigger>
            <SelectContent>{CONFIDENCE_ITEMS.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Outcome</span>
          <Select value={outcome} onValueChange={(v) => { setOutcome(v as string); resetPage(); }} items={OUTCOME_ITEMS}>
            <SelectTrigger aria-label="Outcome filter" className={cn("min-h-11 w-full md:min-h-8", FOCUS_RING)}><SelectValue placeholder="Any outcome" /></SelectTrigger>
            <SelectContent>{OUTCOME_ITEMS.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="flex items-end">
          <Button
            type="button"
            variant="outline"
            disabled={!hasFilters}
            onClick={() => { setDisease("all"); setConfidence("all"); setOutcome("all"); setFrom(""); setTo(""); setPage(1); }}
            className={cn("min-h-11 w-full md:min-h-8", FOCUS_RING)}
          >
            Clear filters
          </Button>
        </div>
      </div>

      <div aria-live="polite" className="text-xs text-muted-foreground">
        {loading ? "Loading diagnoses..." : `${total} ${total === 1 ? "diagnosis" : "diagnoses"}`}
      </div>

      <DataTable
        columns={columns}
        data={rows}
        isLoading={loading && rows.length === 0}
        pageSize={PAGE_SIZE}
        getRowId={(r) => r.id}
        emptyState={{
          icon: ClipboardList,
          title: hasFilters ? "No diagnoses match these filters" : "No diagnoses yet",
          description: hasFilters ? "Try widening the date range or clearing a filter." : "Requests from your storefront's /diagnose page will appear here.",
        }}
      />

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between gap-3">
          <Button type="button" variant="outline" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)} className={cn("min-h-11 md:min-h-8", FOCUS_RING)}>Previous</Button>
          <span className="text-sm text-muted-foreground tabular-nums">Page {page} of {pageCount}</span>
          <Button type="button" variant="outline" disabled={page >= pageCount || loading} onClick={() => setPage((p) => p + 1)} className={cn("min-h-11 md:min-h-8", FOCUS_RING)}>Next</Button>
        </div>
      )}
    </div>
  );
}
