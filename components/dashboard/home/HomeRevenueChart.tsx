"use client";

import dynamic from "next/dynamic";
import type { RevenuePoint } from "@/lib/finance/queries";

// recharts is the project's existing chart library; it is loaded lazily and client-only so the
// Home route's first paint (hero, KPIs, tables) never waits on it.
const RevenueChart = dynamic(() => import("@/components/dashboard/finance/RevenueChart").then((m) => m.RevenueChart), {
  ssr: false,
  loading: () => <div aria-hidden="true" className="h-52 w-full animate-pulse rounded-md bg-muted motion-reduce:animate-none sm:h-56" />,
});

export function HomeRevenueChart({ series, currency }: { series: RevenuePoint[]; currency: string }) {
  return <RevenueChart series={series} range="30d" currency={currency} heightClass="h-52 sm:h-56" />;
}
