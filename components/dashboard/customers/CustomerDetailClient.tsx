"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import type { OrderStatus } from "@prisma/client";
import { toast } from "sonner";
import { ArrowLeft, Bot, Loader2, Lock, ShoppingBag, Stethoscope } from "lucide-react";
import { DataTable } from "@/components/shared/DataTable";
import { Badge } from "@/components/ui/badge";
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
import { CUSTOMERS_PATH, formatMoney, type CustomerRowDTO } from "@/lib/customers/shared";
import type { AiActivity } from "@/lib/customers/queries";

const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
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
    } catch (err) {
      setLoadFailed(true);
      toast.error(apiErrorMessage(err, "Could not load this customer - check your connection and try again."));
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
              className={cn("rounded-sm font-mono text-sm font-medium text-primary hover:underline", FOCUS_RING)}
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
        cell: ({ row }) => <span className="whitespace-nowrap">{dateFormatter.format(new Date(row.original.createdAt))}</span>,
      },
      { accessorKey: "itemCount", header: "Items", meta: { numeric: true } },
      {
        accessorKey: "total",
        header: "Total",
        meta: { numeric: true },
        cell: ({ row }) => <span className="whitespace-nowrap">{formatMoney(row.original.total, row.original.currency)}</span>,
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

  if (notFound) {
    return (
      <div className="flex flex-col items-start gap-3">
        <BackLink />
        <h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">Customer not found</h1>
        <p className="text-sm text-muted-foreground">This customer does not exist on your store.</p>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <BackLink />
      <div className="grid min-w-0 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-1">
          {loadFailed && !customer ? (
            <p className="text-sm text-muted-foreground">This customer could not be loaded. Reload the page to try again.</p>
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

function BackLink() {
  return (
    <Link href={CUSTOMERS_PATH} className={cn("inline-flex w-fit items-center gap-1 rounded-sm text-sm text-muted-foreground hover:text-foreground", FOCUS_RING)}>
      <ArrowLeft className="size-4" aria-hidden="true" />
      All customers
    </Link>
  );
}

function CustomerInfoCard({ customer, currency, onChanged }: { customer: Customer; currency: string; onChanged: (c: Customer) => void }) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function setBlocked(blocked: boolean) {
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
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 break-words">{customer.name}</span>
          {customer.isBlocked && <Badge className="bg-destructive/20 text-destructive">Blocked</Badge>}
        </CardTitle>
        <p className="break-all text-sm text-muted-foreground">{customer.email}</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <Stat label="Joined" value={dateFormatter.format(new Date(customer.joinDate))} />
          <Stat label="Orders" value={String(customer.orderCount)} />
          <Stat label="Total spend" value={formatMoney(customer.totalSpend, currency)} />
          <Stat label="Last order" value={customer.lastOrderDate ? dateFormatter.format(new Date(customer.lastOrderDate)) : "-"} />
        </dl>
        {customer.isBlocked && customer.blockedAt && (
          <p className="text-xs text-muted-foreground">Blocked on {dateTimeFormatter.format(new Date(customer.blockedAt))}. They can still view past orders.</p>
        )}
        {customer.isBlocked ? (
          <Button variant="outline" disabled={busy} onClick={() => void setBlocked(false)} className={cn("w-full", FOCUS_RING)}>
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            Unblock customer
          </Button>
        ) : (
          <Button variant="outline" disabled={busy} onClick={() => setConfirmOpen(true)} className={cn("w-full", FOCUS_RING)}>
            Block customer
          </Button>
        )}
      </CardContent>

      <AlertDialog open={confirmOpen} onOpenChange={(o) => !busy && setConfirmOpen(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Block {customer.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Block {customer.name} from purchasing on your storefront? They can still view past orders. This only affects your store, and you can unblock them at any time.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button onClick={() => void setBlocked(true)} disabled={busy} className={FOCUS_RING}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
              Block customer
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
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
    <Card className="bg-muted/50" data-testid="plan-lock-card">
      <CardContent className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
        <Lock className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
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

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/dashboard/customers/${customerId}/ai-activity`);
        const body = await res.json().catch(() => null);
        if (!res.ok) throw parseApiError(body);
        if (!cancelled) setData(body);
      } catch (err) {
        if (!cancelled) {
          setFailed(true);
          toast.error(apiErrorMessage(err, "Could not load AI activity."));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [customerId]);

  if (failed) return <p className="text-sm text-muted-foreground">AI activity could not be loaded. Reload the page to try again.</p>;
  if (!data) return <Skeleton className="h-40 w-full" />;
  if (data.chats.length === 0 && data.diagnoses.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center">
        <Bot className="size-8 text-muted-foreground" aria-hidden="true" />
        <p className="font-medium">No AI activity yet</p>
        <p className="text-sm text-muted-foreground">Chats and diagnoses this customer starts while signed in will appear here.</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="ai-chats" className="flex flex-col gap-2">
        <h3 id="ai-chats" className="flex items-center gap-2 text-sm font-semibold"><Bot className="size-4" aria-hidden="true" />Chats ({data.chats.length})</h3>
        <ul className="divide-y rounded-lg border">
          {data.chats.map((c) => (
            <li key={c.id} className="flex flex-col gap-0.5 px-3 py-2 text-sm">
              <span className="text-xs text-muted-foreground">{dateTimeFormatter.format(new Date(c.startedAt))} - {c.messageCount} message{c.messageCount === 1 ? "" : "s"}</span>
              <span className="line-clamp-2 break-words">{c.preview ?? "No messages"}</span>
            </li>
          ))}
          {data.chats.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">No chats.</li>}
        </ul>
      </section>
      <section aria-labelledby="ai-diag" className="flex flex-col gap-2">
        <h3 id="ai-diag" className="flex items-center gap-2 text-sm font-semibold"><Stethoscope className="size-4" aria-hidden="true" />Diagnoses ({data.diagnoses.length})</h3>
        <ul className="divide-y rounded-lg border">
          {data.diagnoses.map((d) => (
            <li key={d.id} className="flex flex-col gap-0.5 px-3 py-2 text-sm">
              <span className="text-xs text-muted-foreground">{dateTimeFormatter.format(new Date(d.createdAt))} - {d.status}</span>
              <span>{d.detectedDisease ?? "No result"}{d.confidence !== null ? ` (${Math.round(d.confidence * 100)}% confidence)` : ""}</span>
            </li>
          ))}
          {data.diagnoses.length === 0 && <li className="px-3 py-2 text-sm text-muted-foreground">No diagnoses.</li>}
        </ul>
      </section>
    </div>
  );
}
