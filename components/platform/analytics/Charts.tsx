"use client";

import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { TrendPoint } from "@/lib/platform-analytics-db";

// Module 13.2 - charts on recharts (the Module 6.6 library). Every chart has a visually hidden data table as its text alternative.
// Buckets arrive as UTC ISO dates (YYYY-MM-DD); show "May 14" per day and "May 2026" per month, never the raw ISO string.
export function bucketLabel(bucket: string, unit: "day" | "month"): string {
  const d = new Date(`${bucket}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return bucket;
  return unit === "month" ? d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
const safeN = (n: number) => (Number.isFinite(n) ? n : 0);
const tick = { fill: "var(--muted-foreground)", fontSize: 12 };
// Tooltip uses tenant tokens so it stays readable in dark mode (the library default is a white box).
const tooltipStyle = { contentStyle: { background: "var(--popover)", color: "var(--popover-foreground)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }, itemStyle: { color: "var(--popover-foreground)" }, labelStyle: { color: "var(--popover-foreground)" } } as const;

export function PlanTierChart({ data }: { data: { tier: string; count: number }[] }) {
  if (data.every((d) => !Number.isFinite(d.count) || d.count <= 0)) return <p className="py-8 text-center text-sm text-muted-foreground">No tenants on a plan yet.</p>;
  return (
    <div className="relative">
      <div className="h-64 w-full" role="img" aria-label={`Tenants by plan: ${data.map((d) => `${d.tier} ${safeN(d.count)}`).join(", ")}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
            <CartesianGrid horizontal={false} stroke="var(--border)" />
            <XAxis type="number" allowDecimals={false} tick={tick} axisLine={{ stroke: "var(--border)" }} tickLine={false} />
            <YAxis type="category" dataKey="tier" tick={tick} width={72} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: "var(--muted)" }} {...tooltipStyle} />
            <Bar dataKey="count" fill="var(--primary)" radius={[0, 4, 4, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="sr-only"><table><caption>Tenants by plan tier</caption><thead><tr><th>Tier</th><th>Tenants</th></tr></thead>
        <tbody>{data.map((d) => <tr key={d.tier}><td>{d.tier}</td><td>{safeN(d.count)}</td></tr>)}</tbody></table></div>
    </div>
  );
}

const SERIES = [
  { key: "signups", label: "Signups", color: "var(--primary)" },
  { key: "upgrades", label: "Upgrades", color: "var(--chart-2)" },
  { key: "downgrades", label: "Downgrades", color: "color-mix(in oklch, var(--warning) 60%, var(--foreground))", dash: "6 3" },
  { key: "churn", label: "Churn", color: "var(--destructive)", dash: "2 3" },
] as const satisfies readonly { key: string; label: string; color: string; dash?: string }[];

export function TrendChart({ points, unit }: { points: TrendPoint[]; unit: "day" | "month" }) {
  const total = (k: (typeof SERIES)[number]["key"]) => points.reduce((s, p) => s + (Number.isFinite(p[k]) ? p[k] : 0), 0);
  if (points.length === 0) return <p className="py-8 text-center text-sm text-muted-foreground">No tenant activity in this period yet.</p>;
  return (
    <div className="relative">
      <div className="h-72 w-full" role="img" aria-label={`Signups, upgrades, downgrades and churn per ${unit}: ${SERIES.map((s) => `${s.label} ${total(s.key)}`).join(", ")}`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="bucket" tickFormatter={(b: string) => bucketLabel(b, unit)} tick={tick} minTickGap={24} tickLine={false} axisLine={{ stroke: "var(--border)" }} />
            <YAxis width={32} allowDecimals={false} tick={tick} tickLine={false} axisLine={false} />
            <Tooltip {...tooltipStyle} labelFormatter={(b) => bucketLabel(String(b), unit)} />
            {SERIES.map((s) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={s.color} strokeDasharray={"dash" in s ? s.dash : undefined} strokeWidth={2} dot={false} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
        {SERIES.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block w-4 border-t-2" style={{ borderTopColor: s.color, borderTopStyle: "dash" in s ? "dashed" : "solid" }} />{s.label}: <span className="tabular-nums">{total(s.key)}</span></li>)}
      </ul>
      <div className="sr-only"><table><caption>Tenant lifecycle events per {unit}</caption>
        <thead><tr><th>{unit === "month" ? "Month" : "Day"}</th>{SERIES.map((s) => <th key={s.key}>{s.label}</th>)}</tr></thead>
        <tbody>{points.map((p) => <tr key={p.bucket}><td>{bucketLabel(p.bucket, unit)}</td>{SERIES.map((s) => <td key={s.key}>{safeN(p[s.key])}</td>)}</tr>)}</tbody></table></div>
    </div>
  );
}
