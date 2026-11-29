"use client";

import * as React from "react";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import { cn } from "@/lib/utils";

export const EASE = [0.22, 1, 0.36, 1] as const;

/** Entrance container: children using <RevealItem> stagger in (0.1s) over ~0.6s. Honors prefers-reduced-motion. */
export function RevealGroup({ className, children, stagger = 0.1 }: { className?: string; children: React.ReactNode; stagger?: number }) {
  const reduce = useReducedMotion();
  const variants: Variants = { hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : stagger } } };
  return (
    <motion.div className={className} variants={variants} initial="hidden" animate="show">
      {children}
    </motion.div>
  );
}

export function RevealItem({ className, children }: { className?: string; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const variants: Variants = {
    hidden: reduce ? { opacity: 1 } : { opacity: 0, y: 14 },
    show: { opacity: 1, y: 0, transition: { duration: reduce ? 0 : 0.6, ease: EASE } },
  };
  return (
    <motion.div className={className} variants={variants}>
      {children}
    </motion.div>
  );
}

export type PillTone = "success" | "warning" | "danger" | "neutral" | "info";

const PILL: Record<PillTone, { wrap: string; dot: string }> = {
  success: { wrap: "bg-success/10 text-success-ink ring-success/25", dot: "bg-success" },
  warning: { wrap: "bg-warning/10 text-warning-ink ring-warning/30", dot: "bg-warning" },
  danger: { wrap: "bg-destructive/10 text-destructive ring-destructive/25", dot: "bg-destructive" },
  info: { wrap: "bg-primary/10 text-primary-ink ring-primary/25", dot: "bg-primary" },
  neutral: { wrap: "bg-muted text-muted-foreground ring-border", dot: "bg-muted-foreground/60" },
};

/** Compact status pill with a leading dot — calm, theme-token only. */
export function StatusPill({ tone = "neutral", children, className, dot = true }: { tone?: PillTone; children: React.ReactNode; className?: string; dot?: boolean }) {
  const t = PILL[tone];
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset", t.wrap, className)}>
      {dot && <span aria-hidden className={cn("size-1.5 rounded-full", t.dot)} />}
      {children}
    </span>
  );
}

export const FOCUS_RING = "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none";

/** Tenant-currency money for catalog screens. Never renders NaN/undefined; an invalid currency code falls back to "CODE 0.00". */
export function formatMoney(amount: number | null | undefined, currency: string | null | undefined = "USD"): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "-";
  const code = (currency || "USD").toUpperCase();
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: code }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}

/** Calendar date in the tenant's IANA timezone (UTC when unknown). Empty string for a missing/invalid value, never "Invalid Date". */
export function formatDate(iso: string | null | undefined, timeZone?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: timeZone || "UTC" }).format(d);
  } catch {
    return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(d);
  }
}

/** Whole-number count with thousands separators (en-US so server and client markup match). */
export function formatCount(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? n.toLocaleString("en-US") : "0";
}
