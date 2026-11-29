// F-3014: the company's AI usage by calendar month, for accounting. Months older than the 13-month detail window are already rolled into
// AiUsageMonthly; recent months are summed from the detail rows. The two never overlap (rollupOldEvents deletes only whole months before
// its cutoff), so a plain union is exact. Demo-source rows are excluded, as in every company view.

export interface MonthlyUsageRow {
  month: string; // YYYY-MM (UTC)
  feature: string;
  provider: string;
  keySource: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costMicro: number;
  unmeasured: number;
}

const HEADER = ["month", "feature", "provider", "key_source", "calls", "unmeasured_calls", "input_tokens", "output_tokens", "cost_usd"] as const;

/** RFC 4180-style cell: quoted when it holds a comma, quote or newline; quotes doubled. Formula-leading characters are neutralised. */
export function csvCell(v: string | number): string {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard (provider/feature strings are server-side, still cheap to guard)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Micro-dollars to a decimal USD string with six places (exact: 1 micro = 1e-6 USD). */
export function microToUsd(micro: number): string {
  const sign = micro < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(micro));
  return `${sign}${Math.floor(abs / 1_000_000)}.${String(abs % 1_000_000).padStart(6, "0")}`;
}

/** Sums rows that share (month, feature, provider, keySource) and returns them sorted by month then feature. Pure. */
export function mergeMonthlyRows(rows: MonthlyUsageRow[]): MonthlyUsageRow[] {
  const map = new Map<string, MonthlyUsageRow>();
  for (const r of rows) {
    const k = [r.month, r.feature, r.provider, r.keySource].join("|");
    const cur = map.get(k);
    if (!cur) map.set(k, { ...r });
    else {
      cur.calls += r.calls;
      cur.inputTokens += r.inputTokens;
      cur.outputTokens += r.outputTokens;
      cur.costMicro += r.costMicro;
      cur.unmeasured += r.unmeasured;
    }
  }
  return [...map.values()].sort((a, b) => (a.month === b.month ? (a.feature < b.feature ? -1 : a.feature > b.feature ? 1 : 0) : a.month < b.month ? -1 : 1));
}

export function monthlyUsageCsv(rows: MonthlyUsageRow[]): string {
  const lines = [HEADER.join(",")];
  for (const r of mergeMonthlyRows(rows)) {
    lines.push([r.month, r.feature, r.provider, r.keySource, r.calls, r.unmeasured, r.inputTokens, r.outputTokens, microToUsd(r.costMicro)].map(csvCell).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

/** Rows for one tenant: rolled history plus the live detail rows, demo excluded. Tenant-scoped transaction. */
export async function loadMonthlyUsageRows(tenantId: string): Promise<MonthlyUsageRow[]> {
  const { withTenantContext } = await import("@/lib/auth-db");
  return withTenantContext(tenantId, async (tx) => {
    const rolled = await tx.aiUsageMonthly.findMany({ where: { tenantId, keySource: { not: "demo" } }, orderBy: [{ month: "asc" }] });
    const live = await tx.$queryRaw<{ month: string; feature: string; provider: string; keySource: string; calls: number; unm: number; inTok: bigint; outTok: bigint; cost: bigint }[]>`
      SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM') AS "month", "feature", "provider", "keySource",
             COUNT(*)::int AS "calls", (COUNT(*) FILTER (WHERE "status"='unmeasured'))::int AS "unm",
             COALESCE(SUM("inputTokens"),0)::bigint AS "inTok", COALESCE(SUM("outputTokens"),0)::bigint AS "outTok",
             COALESCE(SUM(CASE WHEN "status"='unmeasured' THEN "reservedMicro" ELSE COALESCE("costMicro",0) END),0)::bigint AS "cost"
      FROM "AiUsageEvent" WHERE "tenantId" = ${tenantId} AND "keySource" <> 'demo'
      GROUP BY 1, 2, 3, 4`;
    return [
      ...rolled.map((r) => ({ month: r.month, feature: r.feature, provider: r.provider, keySource: r.keySource, calls: r.calls, inputTokens: Number(r.inputTokens), outputTokens: Number(r.outputTokens), costMicro: Number(r.costMicro), unmeasured: r.unmeasured })),
      ...live.map((r) => ({ month: r.month, feature: r.feature, provider: r.provider, keySource: r.keySource, calls: r.calls, inputTokens: Number(r.inTok), outputTokens: Number(r.outTok), costMicro: Number(r.cost), unmeasured: r.unm })),
    ];
  });
}
