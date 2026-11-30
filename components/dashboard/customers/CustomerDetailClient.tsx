"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import type { OrderStatus } from "@prisma/client";
import { toast } from "@/lib/toast";
import { Ban, Bot, Check, Copy, Loader2, Lock, ShoppingBag, Stethoscope, UserX } from "lucide-react";
import { formatMinor, formatMoney } from "@/lib/orders/money";
import { averageOrderMinor } from "@/lib/customers/metrics";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { DataTable, type RowAction } from "@/components/dashboard/DataTable";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/dashboard/orders/OrderStatusBadge";
import { cn } from "@/lib/utils";
import { apiErrorMessage, parseApiError } from "@/lib/api-error";
import { formatOrderNumber, type PaymentStatusLabel } from "@/lib/orders/transitions";
import { CUSTOMERS_PATH, type CustomerRowDTO } from "@/lib/customers/shared";
import type { AiActivity } from "@/lib/customers/queries";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const dateTimeFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

type Customer = CustomerRowDTO & { blockedAt: string | null };

interface OrderRow {
  id: string;
  status: OrderStatus;
  total: number;
  refundedAmount: number;
  currency: string;
  createdAt: string;
  itemCount: number;
  paymentStatus: PaymentStatusLabel;
}

export function CustomerDetailClient({ customerId }: { customerId: string }) {
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [ordersTruncated, setOrdersTruncated] = useState(false);
  const [currency, setCurrency] = useState("USD");
  const [aiUnlocked, setAiUnlocked] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/dashboard/customers/${customerId}`);
      const body = await res.json().catch(() => null);
      if (res.status === 404) {
        setNotFound(true);
        return;
      }
      if (!res.ok) throw parseApiError(body);
      setCustomer(body.customer);
      setOrders(body.orders ?? []);
      setOrdersTruncated(!!body.ordersTruncated);
      setCurrency(body.currency ?? "USD");
      setAiUnlocked(!!body.aiActivityUnlocked);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const columns = useMemo<ColumnDef<OrderRow, unknown>[]>(
    () => [
      {
        id: "orderNumber",
        header: "Order",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex flex-col items-start gap-1">
            <Link
              href={`/dashboard/orders/${row.original.id}`}
              className={cn("rounded-sm font-mono text-xs font-semibold text-foreground transition-colors duration-150 hover:text-primary hover:underline motion-reduce:transition-none", FOCUS_RING)}
            >
              {formatOrderNumber(row.original.id)}
            </Link>
            <span className="flex flex-wrap items-center gap-1 sm:hidden">
              <OrderStatusBadge status={row.original.status} refundedAmount={row.original.refundedAmount} total={row.original.total} currency={row.original.currency} />
            </span>
          </div>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Date",
        cell: ({ row }) => <span suppressHydrationWarning className="whitespace-nowrap text-sm text-muted-foreground">{dateFormatter.format(new Date(row.original.createdAt))}</span>,
      },
      {
        accessorKey: "itemCount",
        header: "Items",
        meta: { numeric: true },
        cell: ({ row }) => <span className="font-mono text-sm font-medium tabular-nums text-foreground">{row.original.itemCount}</span>,
      },
      {
        accessorKey: "total",
        header: "Total",
        meta: { numeric: true },
        cell: ({ row }) => <span className="whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-foreground">{formatMoney(row.original.total, row.original.currency)}</span>,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <span className="flex flex-wrap items-center gap-1">
            <OrderStatusBadge status={row.original.status} refundedAmount={row.original.refundedAmount} total={row.original.total} currency={row.original.currency} />
          </span>
        ),
      },
      {
        id: "payment",
        header: "Payment",
        enableSorting: false,
        cell: ({ row }) => <PaymentStatusBadge label={row.original.paymentStatus} />,
      },
    ],
    []
  );

  const rowActions = (o: OrderRow): RowAction[] => [
    { label: "View order", href: `/dashboard/orders/${o.id}` },
    {
      label: "Copy order number",
      onSelect: () => {
        navigator.clipboard.writeText(formatOrderNumber(o.id)).then(
          () => toast.success("Order number copied"),
          () => toast.error("Couldn't copy the order number."),
        );
      },
    },
  ];

  if (notFound) {
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <PageHeader title="Customer not found" breadcrumbs={[...CRUMBS, { label: "Not found" }]} />
        <EmptyState
          variant="page"
          icon={UserX}
          title="This customer does not exist"
          description="They are not on your store, or the link is out of date."
          action={{ label: "Back to customers", href: CUSTOMERS_PATH }}
        />
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title={customer?.name ?? "Customer"}
        breadcrumbs={[...CRUMBS, { label: customer?.name ?? "Customer" }]}
        badge={customer?.isBlocked ? <StatusBadge status="destructive" icon={Ban}>Blocked</StatusBadge> : undefined}
        className="pb-0"
        actions={
          customer && customer.orderCount > 0 ? (
            <Button variant="outline" render={<Link href={`/dashboard/orders?view=all&q=${encodeURIComponent(customer.email)}`} />} nativeButton={false} className={cn("min-h-11 md:min-h-0", FOCUS_RING)}>
              Open in Orders
            </Button>
          ) : undefined
        }
      />
      <div className="grid min-w-0 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-1">
          {loadFailed && !customer ? (
            <Alert variant="destructive">
              <AlertDescription className="flex w-full flex-col items-start gap-2">
                <span>This customer could not be loaded. Check your connection and try again.</span>
                <Button size="sm" variant="outline" className={FOCUS_RING} onClick={() => { setLoadFailed(false); setLoading(true); void load(); }}>Retry</Button>
              </AlertDescription>
            </Alert>
          ) : loading || !customer ? (
            <Skeleton className="h-72 w-full" />
          ) : (
            <CustomerInfoCard customer={customer} currency={currency} onChanged={(next) => setCustomer(next)} />
          )}
        </div>
        <div className="min-w-0 lg:col-span-2">
          <Tabs defaultValue="orders">
            <TabsList aria-label="Customer history">
              <TabsTrigger value="orders">Order History</TabsTrigger>
              <TabsTrigger value="ai">AI Activity</TabsTrigger>
            </TabsList>
            <TabsContent value="orders" className="flex min-w-0 flex-col gap-2">
              <DataTable
                columns={columns}
                data={orders}
                isLoading={loading}
                pageSize={10}
                aria-label="Customer orders"
                toolbar
                rowActions={rowActions}
                rowLabel={(o) => `order ${formatOrderNumber(o.id)}`}
                emptyState={{ icon: ShoppingBag, title: "No orders yet", description: "This customer has not placed an order on your store." }}
              />
              {ordersTruncated && <p className="text-xs text-muted-foreground">Showing the 200 most recent orders.</p>}
            </TabsContent>
            <TabsContent value="ai">
              {loading ? <Skeleton className="h-40 w-full" /> : aiUnlocked ? <AiActivityPanel customerId={customerId} /> : <AiActivityLocked />}
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}

const CRUMBS = [{ label: "Dashboard", href: "/dashboard" }, { label: "Customers", href: CUSTOMERS_PATH }];

function CustomerInfoCard({ customer, currency, onChanged }: { customer: Customer; currency: string; onChanged: (c: Customer) => void }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  async function setBlocked(blocked: boolean) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await fetch(`/api/dashboard/customers/${customer.id}/block`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blocked }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw parseApiError(body);
      onChanged({ ...customer, isBlocked: body.isBlocked, blockedAt: body.blockedAt });
      toast.success(blocked ? `${customer.name} can no longer place orders on your store.` : `${customer.name} can order from your store again.`);
      setConfirmOpen(false);
    } catch (err) {
      toast.error(apiErrorMessage(err, blocked ? "Could not block this customer." : "Could not unblock this customer."));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <Card className="overflow-hidden rounded-2xl border-border/80 bg-card shadow-xs">
      <CardHeader className="border-b border-border/60 bg-muted/20 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-muted/60 font-mono text-base font-semibold text-foreground/90 shadow-2xs">
            {customer.name.trim().slice(0, 1).toUpperCase() || "?"}
          </div>
          <div className="min-w-0 flex-1">
            <CardTitle className="flex flex-wrap items-center gap-2 text-base font-semibold">
              <span className="min-w-0 break-words text-foreground">{customer.name}</span>
              {customer.isBlocked && <StatusBadge status="destructive" icon={Ban}>Blocked</StatusBadge>}
            </CardTitle>
            <CopyEmail email={customer.email} />
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 p-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 text-sm">
          <Stat label="Joined" value={dateFormatter.format(new Date(customer.joinDate))} />
          <Stat label="Orders" value={String(customer.orderCount)} />
          <Stat label="Average order" value={customer.orderCount > 0 ? formatMinor(averageOrderMinor(customer.totalSpend, customer.orderCount, currency), currency) : "-"} />
          <Stat label="Total spend" value={formatMoney(customer.totalSpend, currency)} />
          <Stat label="Last order" value={customer.lastOrderDate ? dateFormatter.format(new Date(customer.lastOrderDate)) : "-"} />
        </dl>
        {customer.isBlocked && customer.blockedAt && (
          <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-xs text-destructive-foreground">
            <p className="font-medium">Blocked customer</p>
            <p className="mt-0.5 text-muted-foreground">Blocked on {dateTimeFormatter.format(new Date(customer.blockedAt))}. They can still view past orders.</p>
          </div>
        )}
        {customer.isBlocked ? (
          <Button variant="outline" disabled={busy} onClick={() => void setBlocked(false)} className={cn("w-full rounded-xl border-border/80 shadow-2xs transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}>
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            {busy ? "Unblocking…" : "Unblock customer"}
          </Button>
        ) : (
          <Button variant="outline" disabled={busy} onClick={() => setConfirmOpen(true)} className={cn("w-full rounded-xl border-border/80 shadow-2xs transition-colors duration-150 motion-reduce:transition-none hover:border-destructive/40 hover:text-destructive", FOCUS_RING)}>
            Block customer
          </Button>
        )}
      </CardContent>

      <AlertDialog open={confirmOpen} onOpenChange={(o) => !busy && setConfirmOpen(o)}>
        <AlertDialogContent className="rounded-2xl border-border/80 shadow-2xl backdrop-blur-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-semibold">Block {customer.name}?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">
              Block {customer.name} from purchasing on your storefront? They can still view past orders. This only affects your store, and you can unblock them at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy} className="rounded-xl border-border/80">Cancel</AlertDialogCancel>
            <Button variant="destructive" onClick={() => void setBlocked(true)} disabled={busy} className={cn("rounded-xl transition-colors duration-150 motion-reduce:transition-none", FOCUS_RING)}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              {busy ? "Blocking…" : "Block customer"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function CopyEmail({ email }: { email: string }) {
  const [copied, setCopied] = useState(false);
  if (email.startsWith("deleted-user-")) return <p className="text-xs italic text-muted-foreground">Anonymised (account deleted)</p>;
  return (
    <div className="flex min-w-0 items-center gap-1">
      <p className="min-w-0 truncate text-xs text-muted-foreground" title={email}>{email}</p>
      <button
        type="button"
        aria-label={copied ? "Email copied" : "Copy email address"}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(email);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            toast.error("Couldn't copy the email.");
          }
        }}
        className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground md:size-7", FOCUS_RING)}
      >
        {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      </button>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border border-border/50 bg-muted/20 p-2.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd suppressHydrationWarning className="font-mono text-sm font-semibold tabular-nums text-foreground">{value}</dd>
    </div>
  );
}

/**
 * Partial-page plan lock (NEW pattern, Module 9.4): the tab trigger stays visible and clickable;
 * only the tab CONTENT is replaced by this inline Card. Reuse for any later AI sub-page that needs
 * "visible-but-locked, not omitted". (Whole-route gating still uses PlanLockedPreview.)
 */
export function InlinePlanLockCard({ message, cta = "Upgrade", href = "/dashboard/billing" }: { message: string; cta?: string; href?: string }) {
  return (
    <Card className="bg-muted/40" data-testid="plan-lock-card">
      <CardContent className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
        <Lock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-sm">{message}</p>
        <Button render={<Link href={href} />} nativeButton={false} className={cn("shrink-0", FOCUS_RING)}>
          {cta}
        </Button>
      </CardContent>
    </Card>
  );
}

function AiActivityLocked() {
  return <InlinePlanLockCard message="Upgrade to Business to view AI chat/diagnosis history for this customer" />;
}

function AiActivityPanel({ customerId }: { customerId: string }) {
  const [data, setData] = useState<AiActivity | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/dashboard/customers/${customerId}/ai-activity`);
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        if (!cancelled) setData(body);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [customerId, attempt]);

  if (failed)
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex w-full flex-wrap items-center justify-between gap-3">
          <span>AI activity could not be loaded.</span>
          <Button size="sm" variant="outline" className={FOCUS_RING} onClick={() => { setFailed(false); setAttempt((n) => n + 1); }}>Retry</Button>
        </AlertDescription>
      </Alert>
    );
  if (!data) return <Skeleton className="h-40 w-full" />;
  if (data.chats.length === 0 && data.diagnoses.length === 0) {
    return (
      <EmptyState icon={Bot} title="No AI activity yet" description="Chats and diagnoses this customer starts while signed in will appear here." />
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="ai-chats" className="flex flex-col gap-2">
        <h3 id="ai-chats" className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Bot className="size-4 text-primary" aria-hidden="true" />
          Chats ({data.chats.length})
        </h3>
        <ul className="divide-y divide-border/60 rounded-xl border border-border/80 bg-card shadow-2xs">
          {data.chats.map((c) => (
            <li key={c.id} className="flex flex-col gap-1 p-3 text-sm transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none">
              <span suppressHydrationWarning className="font-mono text-xs text-muted-foreground">{dateTimeFormatter.format(new Date(c.startedAt))} &middot; {c.messageCount} message{c.messageCount === 1 ? "" : "s"}</span>
              <span className="line-clamp-2 break-words text-foreground/90">{c.preview ?? "No messages"}</span>
            </li>
          ))}
          {data.chats.length === 0 && <li className="p-4 text-sm text-muted-foreground">No chats recorded.</li>}
        </ul>
      </section>
      <section aria-labelledby="ai-diag" className="flex flex-col gap-2">
        <h3 id="ai-diag" className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <Stethoscope className="size-4 text-primary" aria-hidden="true" />
          Diagnoses ({data.diagnoses.length})
        </h3>
        <ul className="divide-y divide-border/60 rounded-xl border border-border/80 bg-card shadow-2xs">
          {data.diagnoses.map((d) => (
            <li key={d.id} className="flex flex-col gap-1 p-3 text-sm transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none">
              <span suppressHydrationWarning className="font-mono text-xs text-muted-foreground">{dateTimeFormatter.format(new Date(d.createdAt))} &middot; {d.status}</span>
              <span className="font-medium text-foreground">{d.detectedDisease ?? "No result"}{d.confidence !== null ? ` (${Math.round(d.confidence * 100)}% confidence)` : ""}</span>
            </li>
          ))}
          {data.diagnoses.length === 0 && <li className="p-4 text-sm text-muted-foreground">No diagnoses recorded.</li>}
        </ul>
      </section>
    </div>
  );
}
