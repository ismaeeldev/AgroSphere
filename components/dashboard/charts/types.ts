import type { FormatOptions } from "@/lib/dashboard/chart-math";

export type Datum = Record<string, string | number | null>;

export interface SeriesDef {
  key: string;
  label: string;
  /** combo charts: how this series is drawn (default follows the chart type). */
  kind?: "line" | "area" | "bar";
  /** 1-8: pins the series to a --dv-N token so a colour follows the entity, not its position. */
  color?: number;
}

export interface ChartBase {
  data: Datum[];
  xKey: string;
  series: SeriesDef[];
  /** How values are formatted (money = integer minor units). */
  format: FormatOptions;
  /** Short x label (axis) and long x label (tooltip, table). */
  xFormat?: (x: string) => string;
  xFormatLong?: (x: string) => string;
  /** Screen-reader summary, e.g. "Revenue per day, 30 days, total $12,345.67". */
  ariaLabel: string;
  /** Tailwind height classes; reserved up front so there is zero layout shift. */
  heightClass?: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyText?: string;
  /** x value of a still-running period (labelled "in progress" in tooltip + table). */
  partialX?: string;
  className?: string;
}

/** Static class names so Tailwind can see them (no inline styles: CSP). Index 0-7 = --dv-1..8. */
export const DV_BG = ["bg-[var(--dv-1)]", "bg-[var(--dv-2)]", "bg-[var(--dv-3)]", "bg-[var(--dv-4)]", "bg-[var(--dv-5)]", "bg-[var(--dv-6)]", "bg-[var(--dv-7)]", "bg-[var(--dv-8)]"] as const;
export const DV_FILL = ["fill-[var(--dv-1)]", "fill-[var(--dv-2)]", "fill-[var(--dv-3)]", "fill-[var(--dv-4)]", "fill-[var(--dv-5)]", "fill-[var(--dv-6)]", "fill-[var(--dv-7)]", "fill-[var(--dv-8)]"] as const;

export const dvIndex = (s: SeriesDef | undefined, i: number) => (s?.color ? s.color - 1 : i) % 8;
export const dvColor = (i: number) => `var(--dv-${(i % 8) + 1})`;
export const seriesColor = (s: SeriesDef, i: number) => dvColor(dvIndex(s, i));
export const DASHES = [undefined, "6 3", "2 3", "10 4 2 4"] as const;
export const DEFAULT_HEIGHT = "h-64 sm:h-72";
