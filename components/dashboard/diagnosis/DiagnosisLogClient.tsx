"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilterBar, FilterField } from "@/components/shared/FilterBar";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "@/lib/toast";
import { ClipboardList, ImageOff } from "lucide-react";
import { DataTable } from "@/components/dashboard/DataTable";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FilterChips } from "@/components/dashboard/lists/FilterChips";
import { UrlPagination } from "@/components/dashboard/lists/UrlPagination";
import { useUrlList } from "@/components/dashboard/lists/useUrlList";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import type { DiagnosisLogRowDTO } from "@/lib/diagnosis/dashboard";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

// Module 11.3 (SRS 3.12.1) - Diagnosis Log. Shared DataTable; filters (disease, date range, confidence level,
// outcome) are sent to the server and composed there with AND.
const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const dateFormatter = (timeZone: string) => {
  const f = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone });
  // an unparseable ISO string must not throw RangeError and blank the table
  return { format: (d: Date) => (Number.isNaN(d.getTime()) ? "Date unavailable" : f.format(d)) };
};
const EXTRA_KEYS = ["disease", "confidence", "outcome", "from", "to"] as const;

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
      <div className="flex size-11 items-center justify-center rounded-lg border border-border/70 bg-muted/50 text-muted-foreground shadow-2xs" role="img" aria-label="Photo unavailable">
        <ImageOff className="size-4" aria-hidden="true" />
      </div>
    );
  }
  return (
    <div className="relative size-11 overflow-hidden rounded-lg border border-border/70 bg-muted/40 shadow-2xs">
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed Cloudinary URL */}
      <img
        src={url}
        alt="Uploaded crop"
        width={44}
        height={44}
        loading="lazy"
        onError={() => setFailed(true)}
        className="size-full object-cover transition-transform duration-200 hover:scale-105 motion-reduce:transition-none"
      />
    </div>
  );
}

export function DiagnosisLogClient({ thresholdPercent, timeZone = "UTC" }: { thresholdPercent: number; timeZone?: string }) {
  // URL-driven: ?page=&pageSize=&sort=&dir=&disease=&confidence=&outcome=&from=&to= (page size capped at 100).
  const list = useUrlList({ extraKeys: EXTRA_KEYS, sorts: ["createdAt", "disease"], defaultSort: null });
  const disease = list.extra.disease || "all";
  const confidence = list.extra.confidence || "all";
  const outcome = list.extra.outcome || "all";
  const from = list.extra.from;
  const to = list.extra.to;

  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [rows, setRows] = useState<DiagnosisLogRowDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [diseaseOptions, setDiseaseOptions] = useState<string[]>([]);
  const [loadError, setLoadError] = useState(false);
  const latest = useRef(0);
  const queryString = list.queryString;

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
      setLoadError(false);
      setLoaded(true);
    } catch (err) {
      if (id === latest.current) setLoadError(true);
      if (id === latest.current) toast.error(apiErrorMessage(err, "Could not load the diagnosis log. Check your connection and try again."));
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const hasFilters = disease !== "all" || confidence !== "all" || outcome !== "all" || !!from || !!to;
  const setFilter = (key: (typeof EXTRA_KEYS)[number], value: string) => list.set({ [key]: value === "all" ? null : value || null });
  const chips = [
    ...(disease !== "all" ? [{ key: "disease", label: "Disease", value: disease }] : []),
    ...(confidence !== "all" ? [{ key: "confidence", label: "Confidence", value: CONFIDENCE_ITEMS.find((i) => i.value === confidence)?.label ?? confidence }] : []),
    ...(outcome !== "all" ? [{ key: "outcome", label: "Outcome", value: OUTCOME_ITEMS.find((i) => i.value === outcome)?.label ?? outcome }] : []),
    ...(from ? [{ key: "from", label: "From", value: from }] : []),
    ...(to ? [{ key: "to", label: "To", value: to }] : []),
  ];

  const columns = useMemo<ColumnDef<DiagnosisLogRowDTO, unknown>[]>(
    () => {
      const dateFmt = dateFormatter(timeZone);
      return [
      { id: "photo", header: "Photo", enableSorting: false, meta: { mobile: "hidden" }, cell: ({ row }) => <Thumb url={row.original.thumbnailUrl} /> },
      {
        accessorKey: "createdAt",
        header: "Date",
        cell: ({ row }) => <span className="whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground">{dateFmt.format(new Date(row.original.createdAt))}</span>,
      },
      {
        accessorKey: "disease",
        header: "Detected disease",
        meta: { mobile: "title" },
        cell: ({ row }) =>
          row.original.status === "failed" ? (
            <span className="text-xs italic text-muted-foreground">Request failed</span>
          ) : (
            <span className="font-medium tracking-tight text-foreground">{row.original.disease ?? "Not identified"}</span>
          ),
      },
      {
        id: "confidence",
        header: "Confidence",
        enableSorting: false,
        cell: ({ row }) => {
          const r = row.original;
          if (r.status === "failed") return <span className="font-mono text-xs text-muted-foreground" aria-label="Not available">&mdash;</span>;
          const pct = r.confidencePercent == null || !Number.isFinite(r.confidencePercent) ? "n/a" : `${r.confidencePercent}%`;
          return r.belowThreshold ? (
            <Badge variant="outline" className="gap-1.5 border-warning/30 bg-warning/10 font-mono text-xs tabular-nums text-foreground shadow-2xs">
              <span className="size-1.5 rounded-full bg-warning" aria-hidden="true" />
              {pct} (below {thresholdPercent}%)
            </Badge>
          ) : (
            <Badge variant="outline" className="gap-1.5 border-success/30 bg-success/10 font-mono text-xs tabular-nums text-foreground shadow-2xs">
              <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
              {pct}
            </Badge>
          );
        },
      },
      {
        id: "products",
        header: "Matched products",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.products.length > 0 ? (
            <span className="block max-w-[16rem] truncate text-xs font-medium text-foreground/90">{row.original.products.map((p) => p.name).join(", ")}</span>
          ) : (
            <span className="text-xs italic text-muted-foreground/80">No match</span>
          ),
      },
      {
        id: "outcome",
        header: "Outcome",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.ledToOrder ? (
            <Badge variant="outline" className="gap-1.5 border-success/30 bg-success/10 text-xs font-medium text-foreground shadow-2xs">
              <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
              Led to order
            </Badge>
          ) : (
            <Badge variant="outline" className="border-border/60 bg-muted/40 text-xs font-medium text-muted-foreground shadow-2xs">
              No order
            </Badge>
          ),
      },
    ];
    },
    [thresholdPercent, timeZone],
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title="Diagnosis log"
        description="Every image diagnosis requested on your storefront, kept as the record of AI-driven advice."
        backHref="/dashboard/ai/diagnosis"
        backLabel="Image diagnosis"
        className="pb-0"
      />

      {/* Error panel directly under the header so it is never below the fold on a phone. */}
      {loadError && !loading ? <ListErrorPanel noun="diagnoses" onRetry={() => load()} /> : null}

      <FilterBar aria-label="Diagnosis log filters">
        <FilterField half label="Disease">
          <Select
            value={disease}
            onValueChange={(v) => { setFilter("disease", v as string); }}
            items={[{ value: "all", label: "All diseases" }, ...diseaseOptions.map((d) => ({ value: d, label: d }))]}
          >
            <SelectTrigger aria-label="Disease filter" className={cn("min-h-11 w-full md:min-h-9", FOCUS_RING)}><SelectValue placeholder="All diseases" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All diseases</SelectItem>
              {diseaseOptions.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}
            </SelectContent>
          </Select>
        </FilterField>
        <FilterField half label="From" htmlFor="diag-from">
          <Input id="diag-from" type="date" value={from} max={to || undefined} onChange={(e) => { setFilter("from", e.target.value); }} className={cn("min-h-11 md:min-h-9", FOCUS_RING)} />
        </FilterField>
        <FilterField half label="To" htmlFor="diag-to">
          <Input id="diag-to" type="date" value={to} min={from || undefined} onChange={(e) => { setFilter("to", e.target.value); }} className={cn("min-h-11 md:min-h-9", FOCUS_RING)} />
        </FilterField>
        <FilterField half label="Confidence">
          <Select value={confidence} onValueChange={(v) => { setFilter("confidence", v as string); }} items={CONFIDENCE_ITEMS}>
            <SelectTrigger aria-label="Confidence level filter" className={cn("min-h-11 w-full md:min-h-9", FOCUS_RING)}><SelectValue placeholder="Any confidence" /></SelectTrigger>
            <SelectContent>{CONFIDENCE_ITEMS.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}</SelectContent>
          </Select>
        </FilterField>
        <FilterField half label="Outcome">
          <Select value={outcome} onValueChange={(v) => { setFilter("outcome", v as string); }} items={OUTCOME_ITEMS}>
            <SelectTrigger aria-label="Outcome filter" className={cn("min-h-11 w-full md:min-h-9", FOCUS_RING)}><SelectValue placeholder="Any outcome" /></SelectTrigger>
            <SelectContent>{OUTCOME_ITEMS.map((i) => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}</SelectContent>
          </Select>
        </FilterField>
        <div className="flex items-end sm:ml-auto">
          <Button
            type="button"
            variant="outline"
            disabled={!hasFilters}
            onClick={list.clearFilters}
            className={cn("min-h-11 w-full md:min-h-9", FOCUS_RING)}
          >
            Clear filters
          </Button>
        </div>
      </FilterBar>

      <FilterChips chips={chips} onRemove={(k) => list.set({ [k]: null })} onClearAll={list.clearFilters} />

      <div aria-live="polite" className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card/70 px-2.5 py-0.5 font-mono text-xs font-medium tabular-nums text-foreground shadow-2xs backdrop-blur-xs">
          <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
          {loading ? "Loading diagnoses..." : `${total} ${total === 1 ? "diagnosis" : "diagnoses"}`}
        </span>
      </div>

      {loadError && !loading ? null : (
      <DataTable
        columns={columns}
        data={rows}
        isLoading={loading && !loaded}
        pageSize={10}
        getRowId={(r) => r.id}
        isFiltered={hasFilters}
        onClearFilters={list.clearFilters}
        totalCount={total}
        aria-label="Diagnosis log"
        server={{
          sort: list.sorting,
          onSortChange: list.setSorting,
          busy: loaded && (loading || list.pending),
          footer: <UrlPagination total={total} page={list.page} pageSize={list.pageSize} busy={loading} />,
        }}
        emptyState={{
          icon: ClipboardList,
          title: hasFilters ? "No diagnoses match these filters" : "No diagnoses yet",
          description: hasFilters ? "Try widening the date range or clearing a filter." : "Requests from your storefront's /diagnose page will appear here.",
        }}
      />
      )}

    </div>
  );
}
