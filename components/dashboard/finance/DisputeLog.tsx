import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/discounts/shared";
import { formatOrderNumber } from "@/lib/orders/transitions";
import type { DisputeRow } from "@/lib/finance/queries";

const DAY_MS = 86_400_000;
const URGENT_DAYS = 3;
const fmtDate = (iso: string, timeZone: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(new Date(iso));

/**
 * Countdown + urgency colour computed ONLY from Order.disputeEvidenceDueBy (Stripe's
 * evidence_details.due_by, populated by Module 8.5) — no fixed 7-21 day window is assumed here.
 * `text-destructive` when fewer than 3 days remain (SRS 3.5.3 / 6.6 UI Reference).
 */
export function deadlineState(dueBy: string | null, outcome: DisputeRow["disputeOutcome"], now: number = Date.now(), timeZone: string = "UTC") {
  // Closed: the Status column already says "Closed" — no deadline to act on any more.
  if (outcome) return { label: "—", urgent: false };
  if (!dueBy) return { label: "Awaiting deadline from Stripe", urgent: false };
  const msLeft = new Date(dueBy).getTime() - now;
  if (msLeft <= 0) return { label: `Passed (${fmtDate(dueBy, timeZone)})`, urgent: true };
  const days = Math.floor(msLeft / DAY_MS);
  const hours = Math.floor((msLeft % DAY_MS) / 3_600_000);
  const label = days >= 1 ? `${days}d ${hours}h left` : `${hours}h left`;
  return { label: `${label} · ${fmtDate(dueBy, timeZone)}`, urgent: msLeft < URGENT_DAYS * DAY_MS };
}

const OUTCOME_CLASSES = {
  won: "bg-success/20 text-success-ink",
  lost: "bg-destructive/20 text-destructive",
} as const;

function humanizeReason(reason: string | null): string {
  if (!reason) return "—";
  return reason.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

// Module 6.6 — Standard+ Dispute/Chargeback log. CROSS-MODULE FIELD-SHAPE DEPENDENCY: every column
// reads one of the four Order fields Module 8.5 must populate (disputeReason, disputeEvidenceDueBy,
// disputeAmount, disputeOutcome). Until then the table renders its empty state.
const ORDER_LINK_CLASS =
  "rounded-sm font-mono text-sm font-medium text-primary-ink hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

export function DisputeLog({ disputes, currency, now, timeZone = "UTC" }: { disputes: DisputeRow[]; currency: string; now: number; timeZone?: string }) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby="dispute-log-title">
      <div>
        <h2 id="dispute-log-title" className="text-base font-semibold">
          Disputes &amp; chargebacks
        </h2>
        <p className="text-sm text-muted-foreground">Respond in Stripe before the deadline — missed deadlines are lost automatically.</p>
      </div>
      {disputes.length === 0 ? (
        <p className="rounded-lg border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          No disputes — chargebacks opened by a customer&apos;s bank will appear here with their response deadline.
        </p>
      ) : (
        <>
          {/* < sm: one card per dispute, so the deadline (the column that matters most) is never
              scrolled off-screen the way a 6-column table would push it at 390px. */}
          <ul className="flex flex-col gap-2.5 sm:hidden">
            {disputes.map((d) => {
              const deadline = deadlineState(d.disputeEvidenceDueBy, d.disputeOutcome, now, timeZone);
              return (
                <li key={d.orderId} className="rounded-xl border border-border/80 bg-card p-4 shadow-2xs transition-colors duration-150 hover:bg-muted/20 motion-reduce:transition-none">
                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/dashboard/orders/${d.orderId}`} className={cn(ORDER_LINK_CLASS, "transition-colors duration-150 hover:text-primary motion-reduce:transition-none")}>
                      {formatOrderNumber(d.orderId)}
                    </Link>
                    <span className="font-mono text-sm font-semibold tabular-nums text-foreground">{formatMoney(d.disputeAmount ?? d.orderTotal, currency)}</span>
                  </div>
                  <p className="mt-1 text-sm text-foreground/90">{humanizeReason(d.disputeReason)}</p>
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                    {d.disputeOutcome ? (
                      <Badge className={OUTCOME_CLASSES[d.disputeOutcome]}>{d.disputeOutcome === "won" ? "Won" : "Lost"}</Badge>
                    ) : (
                      <span className="text-xs font-medium text-muted-foreground">Open</span>
                    )}
                    {!d.disputeOutcome && (
                      <span className={cn("text-right font-mono text-xs", deadline.urgent ? "font-semibold text-destructive" : "text-muted-foreground")}>
                        {deadline.label}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto rounded-xl border border-border/80 bg-card shadow-2xs sm:block">
            <Table>
              <TableHeader>
                <TableRow className="h-10 border-b border-border/80 bg-muted/40 hover:bg-muted/40">
                  <TableHead className="px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Order</TableHead>
                  <TableHead className="px-4 text-right text-xs font-semibold uppercase tracking-wider text-muted-foreground">Amount</TableHead>
                  <TableHead className="px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Reason</TableHead>
                  <TableHead className="px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Status</TableHead>
                  <TableHead className="px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Response deadline</TableHead>
                  <TableHead className="px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Outcome</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {disputes.map((d) => {
                  const deadline = deadlineState(d.disputeEvidenceDueBy, d.disputeOutcome, now, timeZone);
                  return (
                    <TableRow key={d.orderId} className="h-12 transition-colors duration-150 hover:bg-muted/30 motion-reduce:transition-none">
                      <TableCell className="px-4">
                        <Link href={`/dashboard/orders/${d.orderId}`} className={cn(ORDER_LINK_CLASS, "transition-colors duration-150 hover:text-primary motion-reduce:transition-none")}>
                          {formatOrderNumber(d.orderId)}
                        </Link>
                      </TableCell>
                      <TableCell className="px-4 text-right font-mono text-sm font-semibold tabular-nums text-foreground">
                        {formatMoney(d.disputeAmount ?? d.orderTotal, currency)}
                      </TableCell>
                      <TableCell className="px-4 text-sm text-foreground/90">{humanizeReason(d.disputeReason)}</TableCell>
                      <TableCell className="px-4 text-sm text-foreground/80">{d.disputeOutcome ? "Closed" : "Open"}</TableCell>
                      <TableCell className={cn("whitespace-nowrap px-4 font-mono text-sm", deadline.urgent ? "font-semibold text-destructive" : "text-muted-foreground")}>
                        {deadline.label}
                      </TableCell>
                      <TableCell className="px-4">
                        {d.disputeOutcome ? (
                          <Badge className={OUTCOME_CLASSES[d.disputeOutcome]}>{d.disputeOutcome === "won" ? "Won" : "Lost"}</Badge>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </section>
  );
}
