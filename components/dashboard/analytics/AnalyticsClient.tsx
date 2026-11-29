"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { LineChart } from "@/components/dashboard/charts/lazy";
import { trendChartData } from "@/lib/dashboard/chart-export";
import { formatBucket } from "@/lib/dashboard/chart-math";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ListErrorPanel } from "@/components/dashboard/lists/ListErrorPanel";

// Module 12.6 - client pieces of /dashboard/analytics. Report bodies are server components passed in as slots.

export function AnalyticsTabs({ cohort, clv, trend, funnel }: { cohort: ReactNode; clv: ReactNode; trend: ReactNode; funnel: ReactNode }) {
  return (
    <Tabs defaultValue="cohort" className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsList aria-label="Analytics reports" className="h-10 rounded-xl border border-border/80 bg-muted/50 p-1 shadow-2xs backdrop-blur-xs">
          <TabsTrigger value="cohort" className="rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-2xs transition-all duration-150 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs motion-reduce:transition-none">
            Cohort retention
          </TabsTrigger>
          <TabsTrigger value="clv" className="rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-2xs transition-all duration-150 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs motion-reduce:transition-none">
            Lifetime value
          </TabsTrigger>
          <TabsTrigger value="trend" className="rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-2xs transition-all duration-150 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs motion-reduce:transition-none">
            Product trend
          </TabsTrigger>
          <TabsTrigger value="funnel" className="rounded-lg px-3.5 py-1.5 text-xs font-semibold shadow-2xs transition-all duration-150 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-xs motion-reduce:transition-none">
            Diagnosis funnel
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="cohort" className="mt-0 focus-visible:outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">{cohort}</TabsContent>
      <TabsContent value="clv" className="mt-0 focus-visible:outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">{clv}</TabsContent>
      <TabsContent value="trend" className="mt-0 focus-visible:outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">{trend}</TabsContent>
      <TabsContent value="funnel" className="mt-0 focus-visible:outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">{funnel}</TabsContent>
    </Tabs>
  );
}

/** Inline error + Retry: re-runs the server component tree (router.refresh), so it genuinely re-fetches. */
export function RetryPanel({ label }: { label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ListErrorPanel noun={label.toLowerCase()} retrying={pending} onRetry={() => start(() => router.refresh())} />
  );
}

export function TrendChart({ months, series, currency }: { months: string[]; series: { name: string; seriesMinor: number[] }[]; currency: string }) {
  // seriesMinor is integer minor units straight from the query; the kit formats it, nothing is divided here.
  const data = trendChartData(months, series);
  return (
    <LineChart
      data={data}
      xKey="month"
      series={series.map((s, j) => ({ key: `p${j}`, label: s.name }))}
      format={{ kind: "money", currency }}
      xFormat={(m) => formatBucket(`${m}-01`, "month")}
      xFormatLong={(m) => formatBucket(`${m}-01`, "month", true)}
      partialX={months[months.length - 1]}
      ariaLabel={`Monthly revenue for the top ${series.length} products over ${months.length} months. The latest month is still in progress. The data table below has the same figures.`}
    />
  );
}
