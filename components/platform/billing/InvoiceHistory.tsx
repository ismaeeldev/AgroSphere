"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Receipt } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { InvoiceRow, InvoiceDisplayStatus } from "@/lib/billing/invoices";
import { handleSessionExpired } from "@/components/platform/settings/api";
import { RetryButton } from "./RetryButton";

// Module 13.1 - per-tenant platform invoice history. Reads /api/super-admin/billing/invoices/[tenantId] (owner-only, newest 50).
const STATUS: Record<InvoiceDisplayStatus, { label: string; cls: string }> = {
  paid: { label: "Paid", cls: "border border-success/40 bg-success/15 text-success-ink" },
  open: { label: "Open", cls: "border border-border/80 bg-muted/60 text-muted-foreground" },
  past_due: { label: "Past due", cls: "border border-destructive/40 bg-destructive/10 text-destructive" },
  void: { label: "Void", cls: "border border-border/80 bg-muted/60 text-muted-foreground" },
  uncollectible: { label: "Uncollectible", cls: "border border-destructive/40 bg-destructive/10 text-destructive" },
  other: { label: "Other", cls: "border border-border/80 bg-muted/60 text-muted-foreground" },
};
const fmtMoney = (minor: number, currency: string) => {
  if (!Number.isFinite(minor)) minor = 0;
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(minor / 100); }
  catch { return `${(minor / 100).toFixed(2)} ${currency.toUpperCase()}`; }
};
const fmtDate = (iso: string | null) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }) : "-";
};

export function InvoiceTable({ invoices }: { invoices: InvoiceRow[] }) {
  if (invoices.length === 0) return <EmptyState icon={Receipt} variant="inline" title="No invoices yet" description="This tenant has not been billed on the platform account." />;
  return (
    <div className="relative overflow-x-auto rounded-xl border border-border/80 bg-card shadow-xs">
      <Table className="min-w-[640px]">
        <caption className="sr-only">Platform invoices for this tenant, newest first (most recent 50)</caption>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40 border-b border-border/80">
            <TableHead scope="col" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Billing period</TableHead>
            <TableHead scope="col" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Status</TableHead>
            <TableHead scope="col" className="text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">Amount due</TableHead>
            <TableHead scope="col" className="text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">Amount paid</TableHead>
            <TableHead scope="col" className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Paid on</TableHead>
            <TableHead scope="col" className="text-right text-xs font-medium uppercase tracking-wider text-muted-foreground">Failed attempts</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="divide-y divide-border/60">
          {invoices.map((i) => (
            <TableRow key={i.id} data-testid="invoice-row" className="hover:bg-muted/20 transition-colors motion-reduce:transition-none">
              <TableCell className="whitespace-nowrap text-sm text-foreground">{i.periodStart || i.periodEnd ? `${fmtDate(i.periodStart)} to ${fmtDate(i.periodEnd)}` : fmtDate(i.createdAt)}</TableCell>
              <TableCell><span className={cn("inline-block whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium", (STATUS[i.status] ?? STATUS.other).cls)}>{(STATUS[i.status] ?? STATUS.other).label}</span></TableCell>
              <TableCell className="text-right font-mono text-sm tabular-nums text-foreground">{fmtMoney(i.amountDueMinor, i.currency)}</TableCell>
              <TableCell className="text-right font-mono text-sm tabular-nums text-foreground">{fmtMoney(i.amountPaidMinor, i.currency)}</TableCell>
              <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{fmtDate(i.paidAt)}</TableCell>
              <TableCell className="text-right font-mono text-sm tabular-nums text-muted-foreground">{Number.isFinite(i.failedAttempts) ? i.failedAttempts : 0}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

type State = { kind: "loading" } | { kind: "error" } | { kind: "ok"; invoices: InvoiceRow[] };

export function InvoiceHistory({ tenantId }: { tenantId: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const seq = useRef(0);
  const run = useCallback((id: string) => {
    const mine = ++seq.current; // ignore a stale response (retry while a previous request is in flight)
    fetch(`/api/super-admin/billing/invoices/${encodeURIComponent(id)}`)
      .then((r) => { if (handleSessionExpired(r.status)) return Promise.reject(new Error("expired")); return r.ok ? r.json() : Promise.reject(new Error("invoices")); })
      .then((b: { invoices: InvoiceRow[] }) => { if (mine === seq.current) setState({ kind: "ok", invoices: b.invoices }); })
      .catch(() => { if (mine === seq.current) setState({ kind: "error" }); });
  }, []);
  const load = useCallback((id: string) => { setState({ kind: "loading" }); run(id); }, [run]);
  useEffect(() => { run(tenantId); }, [tenantId, run]);
  return (
    <section aria-labelledby="invoices-h" className="flex flex-col gap-3" id="invoices">
      <h3 id="invoices-h" className="font-heading text-base font-semibold">Invoice history</h3>
      {state.kind === "loading" && <div className="h-32 animate-pulse motion-reduce:animate-none rounded-xl bg-muted" role="status" aria-busy="true" aria-label="Loading invoices" />}
      {state.kind === "error" && (
        <div className="flex flex-col items-start gap-2" role="alert">
          <p className="text-sm text-destructive">Could not load invoices for this tenant. Try again.</p>
          <RetryButton onRetry={() => load(tenantId)} />
        </div>
      )}
      {state.kind === "ok" && <InvoiceTable invoices={state.invoices} />}
    </section>
  );
}
