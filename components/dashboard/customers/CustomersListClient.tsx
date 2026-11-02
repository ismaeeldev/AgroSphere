"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { Check, Copy, Download, Loader2, Users } from "lucide-react";
import { DataTable } from "@/components/shared/DataTable";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import {
  CUSTOMERS_PATH,
  ORDER_TIERS,
  ORDER_TIER_LABELS,
  SPEND_TIERS,
  SPEND_TIER_LABELS,
  formatMoney,
  type CustomerRowDTO,
} from "@/lib/customers/shared";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function CustomersListClient() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [orderTier, setOrderTier] = useState("all");
  const [spendTier, setSpendTier] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [customers, setCustomers] = useState<CustomerRowDTO[]>([]);
  const [totalCustomers, setTotalCustomers] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [currency, setCurrency] = useState("USD");
  const [storefrontUrl, setStorefrontUrl] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (debouncedSearch) params.set("q", debouncedSearch);
    if (orderTier !== "all") params.set("orderTier", orderTier);
    if (spendTier !== "all") params.set("spendTier", spendTier);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return params.toString();
  }, [debouncedSearch, orderTier, spendTier, from, to]);

  const latestReq = useRef(0);

  const load = useCallback(async () => {
    const reqId = ++latestReq.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard/customers${queryString ? `?${queryString}` : ""}`);
      const body = await res.json().catch(() => null);
      if (reqId !== latestReq.current) return; // superseded by a newer filter change
      if (!res.ok) throw parseApiError(body);
      setCustomers(body.customers ?? []);
      setTotalCustomers(body.totalCustomers ?? 0);
      setTruncated(!!body.truncated);
      setCurrency(body.currency ?? "USD");
      setStorefrontUrl(body.storefrontUrl ?? null);
      setLoaded(true);
    } catch (err) {
      if (reqId === latestReq.current) toast.error(apiErrorMessage(err, "Could not load customers - check your connection and try again."));
    } finally {
      if (reqId === latestReq.current) setLoading(false);
    }
  }, [queryString]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const hasFilters = !!(debouncedSearch || search || orderTier !== "all" || spendTier !== "all" || from || to);

  async function exportCsv() {
    setExporting(true);
    try {
      const res = await fetch(`/api/dashboard/customers/export${queryString ? `?${queryString}` : ""}`);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw parseApiError(body);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      if (res.headers.get("X-Truncated") === "true") toast.warning("The export was capped at 10,000 rows - narrow the filters to export the rest.");
    } catch (err) {
      toast.error(apiErrorMessage(err, "Could not export customers - check your connection and try again."));
    } finally {
      setExporting(false);
    }
  }

  const columns = useMemo<ColumnDef<CustomerRowDTO, unknown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => (
          <div className="flex min-w-0 flex-col items-start gap-1">
            <Link
              href={`${CUSTOMERS_PATH}/${row.original.id}`}
              className={cn("max-w-[14rem] truncate rounded-sm font-medium text-primary hover:underline", FOCUS_RING)}
            >
              {row.original.name}
            </Link>
            {row.original.isBlocked && (
              <Badge variant="destructive" className="sm:hidden">Blocked</Badge>
            )}
          </div>
        ),
      },
      {
        accessorKey: "email",
        header: "Email",
        cell: ({ row }) => <span className="block max-w-[16rem] truncate text-muted-foreground">{row.original.email}</span>,
      },
      {
        accessorKey: "joinDate",
        header: "Joined",
        cell: ({ row }) => <span className="whitespace-nowrap">{dateFormatter.format(new Date(row.original.joinDate))}</span>,
      },
      { accessorKey: "orderCount", header: "Orders", meta: { numeric: true } },
      {
        accessorKey: "totalSpend",
        header: "Total spend",
        meta: { numeric: true },
        cell: ({ row }) => <span className="whitespace-nowrap">{formatMoney(row.original.totalSpend, currency)}</span>,
      },
      {
        accessorKey: "lastOrderDate",
        header: "Last order",
        cell: ({ row }) =>
          row.original.lastOrderDate ? (
            <span className="whitespace-nowrap">{dateFormatter.format(new Date(row.original.lastOrderDate))}</span>
          ) : (
            <span className="text-muted-foreground">-</span>
          ),
      },
      {
        accessorKey: "isBlocked",
        header: "Status",
        cell: ({ row }) =>
          // An unblocked customer is the unremarkable default - no badge at all.
          row.original.isBlocked ? <Badge className="bg-destructive/20 text-destructive">Blocked</Badge> : null,
      },
    ],
    [currency]
  );

  // Brand-new tenant: no customers at all (not "none match the filters").
  if (loaded && totalCustomers === 0 && !hasFilters) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Customers</h1>
        <ShareStorefrontEmpty url={storefrontUrl} />
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Customers</h1>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <Button variant="outline" onClick={() => void exportCsv()} disabled={exporting || loading} className={FOCUS_RING}>
            {exporting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
            {exporting ? "Exporting..." : "Export CSV"}
          </Button>
          <p className="text-xs text-muted-foreground">Exports the currently filtered list</p>
        </div>
      </div>

      <div className="flex flex-col gap-3 md:flex-row md:items-center md:flex-wrap">
        <div className="flex flex-col gap-1">
          <Label htmlFor="customer-search" className="text-xs text-muted-foreground">Search</Label>
          <Input
            id="customer-search"
            placeholder="Name or email..."
            value={search}
            maxLength={100}
            onChange={(e) => setSearch(e.target.value)}
            className={cn("w-full md:w-56", FOCUS_RING)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Orders</span>
          <Select
            value={orderTier}
            onValueChange={(v) => setOrderTier(v as string)}
            items={[{ value: "all", label: "Any number" }, ...ORDER_TIERS.map((t) => ({ value: t, label: ORDER_TIER_LABELS[t] }))]}
          >
            <SelectTrigger aria-label="Order count filter" className={cn("w-full md:w-40", FOCUS_RING)}>
              <SelectValue placeholder="Orders" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any number</SelectItem>
              {ORDER_TIERS.map((t) => (
                <SelectItem key={t} value={t}>{ORDER_TIER_LABELS[t]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Total spend</span>
          <Select
            value={spendTier}
            onValueChange={(v) => setSpendTier(v as string)}
            items={[{ value: "all", label: "Any amount" }, ...SPEND_TIERS.map((t) => ({ value: t, label: SPEND_TIER_LABELS[t] }))]}
          >
            <SelectTrigger aria-label="Total spend filter" className={cn("w-full md:w-40", FOCUS_RING)}>
              <SelectValue placeholder="Total spend" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any amount</SelectItem>
              {SPEND_TIERS.map((t) => (
                <SelectItem key={t} value={t}>{SPEND_TIER_LABELS[t]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {/* Join-date range: the same From/To pair of date inputs Module 6.5's Orders list uses. */}
        <div className="flex gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Label htmlFor="customer-from" className="text-xs text-muted-foreground">Joined from</Label>
            <Input id="customer-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={cn("md:w-40", FOCUS_RING)} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Label htmlFor="customer-to" className="text-xs text-muted-foreground">Joined to</Label>
            <Input id="customer-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={cn("md:w-40", FOCUS_RING)} />
          </div>
        </div>
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            className={cn("self-start md:self-end", FOCUS_RING)}
            onClick={() => {
              setSearch("");
              setOrderTier("all");
              setSpendTier("all");
              setFrom("");
              setTo("");
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      <DataTable
        columns={columns}
        data={customers}
        isLoading={loading}
        pageSize={20}
        emptyState={{
          icon: Users,
          title: "No customers match these filters",
          description: "Try adjusting or clearing your filters.",
        }}
      />
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {loading ? "Loading..." : `${customers.length} customer${customers.length === 1 ? "" : "s"}${hasFilters ? " match" : ""}`}
        {truncated ? " - showing the 500 newest, narrow the filters to see others." : ""}
      </p>
    </div>
  );
}

function ShareStorefrontEmpty({ url }: { url: string | null }) {
  const [copied, setCopied] = useState(false);
  const display = url ? url.replace(/^https?:\/\//, "") : "";

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy - select the link and copy it manually.");
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-4 rounded-xl border border-dashed bg-card px-4 py-10 text-center" data-testid="customers-empty">
      <Users className="size-10 text-muted-foreground" aria-hidden="true" />
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Share your storefront link to start getting customers</h2>
        <p className="text-sm text-muted-foreground">Customers appear here once they create an account on your store.</p>
      </div>
      {url && (
        <div className="flex w-full max-w-md items-center gap-2 rounded-md border bg-muted/40 p-2">
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            data-testid="storefront-url"
            className={cn("min-w-0 flex-1 truncate rounded-sm px-1 text-left text-sm font-medium hover:underline", FOCUS_RING)}
          >
            {display}
          </a>
          <Button type="button" size="sm" variant="outline" onClick={() => void copy()} className={FOCUS_RING} aria-label="Copy storefront link">
            {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      )}
    </div>
  );
}
