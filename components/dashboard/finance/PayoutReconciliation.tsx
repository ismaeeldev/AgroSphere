import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/discounts/shared";
import { formatOrderNumber } from "@/lib/orders/transitions";
import type { PayoutRow } from "@/lib/finance/queries";

const fmtDate = (iso: string, timeZone: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(new Date(iso));

// Module 6.6 — Standard+ Payout Reconciliation (payout date, amount, linked orders). Data comes from
// lib/finance/queries.ts's getPayouts, reading Stripe Connect payouts; it
// returns [] (empty state) when Connect is not set up or Stripe is unreachable.
export function PayoutReconciliation({ payouts, timeZone = "UTC" }: { payouts: PayoutRow[]; timeZone?: string }) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby="payouts-title">
      <div>
        <h2 id="payouts-title" className="text-base font-semibold">
          Payout reconciliation
        </h2>
        <p className="text-sm text-muted-foreground">Each Stripe payout to your bank, with the orders it covers.</p>
      </div>
      {payouts.length === 0 ? (
        // Plain block, not a colSpan table cell: a nowrap cell inside a horizontally-scrolling
        // table clipped this sentence at 390px.
        <p className="rounded-lg border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          No payouts to show yet. They appear here once Stripe Connect is active and Stripe starts paying out your sales.
        </p>
      ) : (
        <>
          {/* < sm: stacked cards; the linked-order list wraps instead of forcing a sideways scroll. */}
          <ul className="flex flex-col gap-2.5 sm:hidden">
            {payouts.map((p) => (
              <li key={p.payoutId} className="rounded-xl border border-border/80 bg-card p-4 shadow-2xs transition-colors duration-150 hover:bg-muted/20 motion-reduce:transition-none">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">{fmtDate(p.arrivalDate, timeZone)}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-foreground">{formatMoney(p.amount, p.currency)}</span>
                </div>
                <p className="mt-2 break-words font-mono text-xs text-muted-foreground border-t border-border/50 pt-2">
                  {p.linkedOrderIds.length === 0 ? "No linked orders" : p.linkedOrderIds.map(formatOrderNumber).join(", ")}
                </p>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-border/80 bg-card shadow-2xs sm:block">
            <Table>
              <TableHeader>
                <TableRow className="h-10 border-b border-border/80 bg-muted/40 hover:bg-muted/40">
                  <TableHead className="px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Payout date</TableHead>
                  <TableHead className="px-4 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">Amount</TableHead>
                  <TableHead className="px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Linked orders</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payouts.map((p) => (
                  <TableRow key={p.payoutId} className="h-12 transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none">
                    <TableCell className="whitespace-nowrap px-4 text-sm font-medium text-foreground">{fmtDate(p.arrivalDate, timeZone)}</TableCell>
                    <TableCell className="px-4 text-right font-mono text-sm font-semibold tabular-nums text-foreground">{formatMoney(p.amount, p.currency)}</TableCell>
                    <TableCell className="whitespace-normal px-4 font-mono text-xs text-muted-foreground">
                      {p.linkedOrderIds.length === 0 ? "—" : p.linkedOrderIds.map(formatOrderNumber).join(", ")}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </section>
  );
}
