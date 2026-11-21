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
  paid: { label: "Paid", cls: "bg-success text-success-foreground" },
  open: { label: "Open", cls: "bg-muted text-muted-foreground" },
  past_due: { label: "Past due", cls: "bg-destructive text-destructive-foreground" },
  void: { label: "Void", cls: "bg-muted text-muted-foreground" },
  uncollectible: { label: "Uncollectible", cls: "bg-destructive text-destructive-foreground" },
  other: { label: "Other", cls: "bg-muted text-muted-foreground" },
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
    <div className="relative overflow-x-auto rounded-lg border">
      <Table className="min-w-[640px]">
        <caption className="sr-only">Platform invoices for this tenant, newest first (most recent 50)</caption>
        <TableHeader>
          <TableRow className="bg-muted/50 hover:bg-muted/50">
            <TableHead scope="col">Billing period</TableHead>
            <TableHead scope="col">Status</TableHead>
            <TableHead scope="col" className="text-right">Amount due</TableHead>
            <TableHead scope="col" className="text-right">Amount paid</TableHead>
            <TableHead scope="col">Paid on</TableHead>
            <TableHead scope="col" className="text-right">Failed attempts</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {invoices.map((i) => (
            <TableRow key={i.id} data-testid="invoice-row">
              <TableCell className="whitespace-nowrap">{i.periodStart || i.periodEnd ? `${fmtDate(i.periodStart)} to ${fmtDate(i.periodEnd)}` : fmtDate(i.createdAt)}</TableCell>
              <TableCell><span className={cn("inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", (STATUS[i.status] ?? STATUS.other).cls)}>{(STATUS[i.status] ?? STATUS.other).label}</span></TableCell>
              <TableCell className="text-right tabular-nums">{fmtMoney(i.amountDueMinor, i.currency)}</TableCell>
              <TableCell className="text-right tabular-nums">{fmtMoney(i.amountPaidMinor, i.currency)}</TableCell>
              <TableCell className="whitespace-nowrap">{fmtDate(i.paidAt)}</TableCell>
              <TableCell className="text-right tabular-nums">{Number.isFinite(i.failedAttempts) ? i.failedAttempts : 0}</TableCell>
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
