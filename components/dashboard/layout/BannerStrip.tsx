"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ChevronDown, CreditCard, Info, OctagonAlert, PackageMinus, TriangleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";

// ONE compact strip for the dashboard content area at every width (a one-line row on desktop, about 44px instead of three stacked banners). It replaces the stacked Stripe / demo / low-stock /
// announcement banners that ate a third of the first screen. Shows the highest-priority message, a "+N" count and an
// expand control that reveals every message with its link and dismiss button. Height is reserved (min-h-11) so nothing shifts.
export type StripKind = "payments" | "announcement" | "low-stock" | "demo";
export type StripSeverity = "info" | "warning" | "critical";

export interface StripMessage {
  key: string;
  kind: StripKind;
  severity: StripSeverity;
  title?: string;
  text: string;
  action?: { label: string; href: string; external?: boolean };
  onDismiss?: () => void;
  dismissLabel?: string;
}

/**
 * Priority (lower = shown first): payments blocked > critical announcement > low stock > warning announcement > demo notice > info.
 * Exported for tests and for the md+ stack, so both views order identically.
 */
export function stripPriority(m: Pick<StripMessage, "kind" | "severity">): number {
  if (m.kind === "payments") return 0;
  if (m.kind === "announcement" && m.severity === "critical") return 1;
  if (m.kind === "low-stock") return 2;
  if (m.kind === "announcement" && m.severity === "warning") return 3;
  if (m.kind === "demo") return 4;
  return 5;
}

export function orderStripMessages<T extends Pick<StripMessage, "kind" | "severity">>(ms: T[]): T[] {
  return ms.map((m, i) => ({ m, i })).sort((a, b) => stripPriority(a.m) - stripPriority(b.m) || a.i - b.i).map((x) => x.m);
}

/** Payments-blocked (and critical announcements) are urgent: role="alert". Everything else is role="status". */
export const isUrgent = (m: Pick<StripMessage, "kind" | "severity">) => m.kind === "payments" || m.severity === "critical";

const ICON = { payments: CreditCard, "low-stock": PackageMinus, demo: Info, announcement: Info } as const;
function StripIcon({ m, className }: { m: StripMessage; className?: string }) {
  const I = m.kind === "announcement" ? (m.severity === "critical" ? OctagonAlert : m.severity === "warning" ? TriangleAlert : Info) : ICON[m.kind];
  return <I className={className} aria-hidden="true" />;
}
const TONE: Record<StripSeverity, string> = {
  info: "border-border bg-muted",
  warning: "border-warning/40 bg-warning/10",
  critical: "border-destructive/40 bg-destructive/10",
};
const LINK = "inline-flex min-h-11 items-center rounded-sm font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const ICON_BTN = "inline-flex size-11 shrink-0 items-center justify-center rounded-md outline-none transition-colors duration-150 hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none";

function ActionLink({ a }: { a: NonNullable<StripMessage["action"]> }) {
  if (a.external) {
    return <a href={a.href} className={LINK} target="_blank" rel="noopener noreferrer">{a.label}<span className="sr-only"> (opens in a new tab)</span></a>;
  }
  if (a.href.startsWith("/api/")) return <a href={a.href} className={LINK}>{a.label}</a>;
  return <Link href={a.href} className={LINK}>{a.label}</Link>;
}

function Body({ m }: { m: StripMessage }) {
  return (
    <span className="min-w-0 break-words">
      {m.title && <span className="font-semibold">{m.title} </span>}
      <span>{m.text}</span>
    </span>
  );
}

export function BannerStrip({ messages, defaultOpen = false }: { messages: StripMessage[]; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const listId = useId();
  const ordered = orderStripMessages(messages);
  if (ordered.length === 0) return null;
  const top = ordered[0];
  const more = ordered.length - 1;
  const urgent = isUrgent(top);
  return (
    <section aria-label="Notices" data-testid="dashboard-banner-strip" data-open={open ? "true" : "false"} className={cn("mx-4 mt-4 overflow-hidden rounded-xl border text-[13px] text-foreground sm:mx-6 lg:mx-8", TONE[top.severity])}>
      <div className="flex min-h-11 items-center gap-2.5 ps-4 pe-2">
        <StripIcon m={top} className="size-4 shrink-0" />
        <div role={open && more > 0 ? undefined : urgent ? "alert" : "status"} data-strip-summary className={cn("min-w-0 flex-1 py-1.5", !open && more > 0 && "line-clamp-2")}>
          {open && more > 0 ? <span className="font-semibold">All notices ({ordered.length})</span> : <Body m={top} />}
        </div>
        {more === 0 && top.action && <ActionLink a={top.action} />}
        {more === 0 && top.onDismiss && (
          <button type="button" onClick={top.onDismiss} aria-label={top.dismissLabel ?? `Dismiss: ${top.text}`} className={ICON_BTN}>
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
        {more > 0 && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            aria-label={`+${more} more ${more === 1 ? "notice" : "notices"}`}
            onClick={() => setOpen((v) => !v)}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold outline-none transition-colors duration-150 hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none"
          >
            <span className="rounded-full bg-foreground/10 px-1.5 py-0.5 tabular-nums" data-strip-count>+{more}</span>
            <ChevronDown className={cn("size-4 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
          </button>
        )}
      </div>
      {more > 0 && (
        <div id={listId} className={cn("grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
          <div className="min-h-0 overflow-hidden" aria-hidden={!open || undefined} inert={!open || undefined}>
            <ul className="divide-y border-t border-foreground/10">
              {ordered.map((m) => {
                return (
                  <li key={m.key} data-strip-kind={m.kind} role={isUrgent(m) ? "alert" : undefined} className="flex items-start gap-2 py-1 ps-4 pe-1">
                    <StripIcon m={m} className="mt-3 size-4 shrink-0" />
                    <div className="min-w-0 flex-1 py-2">
                      <Body m={m} />
                      {m.action && <div><ActionLink a={m.action} /></div>}
                    </div>
                    {m.onDismiss && (
                      <button type="button" onClick={m.onDismiss} aria-label={m.dismissLabel ?? `Dismiss: ${m.text}`} className={ICON_BTN}>
                        <X className="size-4" aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
