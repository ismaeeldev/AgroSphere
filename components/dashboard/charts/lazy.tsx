"use client";

import dynamic from "next/dynamic";
import { cn } from "@/lib/utils";
import { DEFAULT_HEIGHT } from "./types";
import type { CartesianProps } from "./CartesianChart";

// recharts is loaded lazily and client-only so a route's first paint never waits on it. The fallback
// reserves the SAME height as the chart (zero CLS).
function Reserve({ heightClass }: { heightClass?: string }) {
  return <div role="status" aria-label="Loading chart" className={cn(heightClass ?? DEFAULT_HEIGHT, "w-full animate-pulse rounded-md bg-muted motion-reduce:animate-none")} />;
}

export const CartesianChart = dynamic(() => import("./CartesianChart").then((m) => m.CartesianChart), { ssr: false, loading: () => <Reserve /> });
export const DonutChart = dynamic(() => import("./DonutChart").then((m) => m.DonutChart), { ssr: false, loading: () => <Reserve heightClass="h-64" /> });

// Named wrappers so call sites read as the chart they want.
type P = Omit<CartesianProps, "variant" | "horizontal">;
export const LineChart = (p: P) => <CartesianChart {...p} variant="line" />;
export const AreaChart = (p: P) => <CartesianChart {...p} variant="area" />;
export const BarChart = (p: P) => <CartesianChart {...p} variant="bar" />;
export const HorizontalBarChart = (p: P) => <CartesianChart {...p} variant="bar" horizontal />;
/** Bars + line on ONE shared axis (same unit); different units belong in two charts. */
export const ComboChart = (p: P) => <CartesianChart {...p} variant="combo" />;

export { FunnelChart } from "./FunnelChart";
export { Heatmap } from "./Heatmap";
export { Sparkline } from "./Sparkline";
export type { DonutSlice } from "./DonutChart";
