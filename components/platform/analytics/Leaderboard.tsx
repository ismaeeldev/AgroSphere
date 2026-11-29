import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMinor, type LeaderboardMetric } from "@/lib/platform-analytics/shared";
import type { LeaderboardRow } from "@/lib/platform-analytics-db";
import { RankCell } from "./widgets";

const METRIC_HEAD: Record<LeaderboardMetric, string> = { revenue: "Revenue", orders: "Paid orders", ai: "AI requests" };

export function LeaderboardTable({ metric, rows }: { metric: LeaderboardMetric; rows: LeaderboardRow[] }) {
  if (rows.length === 0) {
    return (
      <Card className="rounded-xl border-border/80 shadow-2xs">
        <CardContent className="p-6 text-center text-sm text-muted-foreground">No tenant activity in this window yet.</CardContent>
      </Card>
    );
  }
  return (
    <Card className="rounded-xl border-border/80 py-0 shadow-2xs">
      <CardContent className="relative overflow-x-auto p-0">
        <Table>
          <caption className="sr-only">Top tenants by {METRIC_HEAD[metric].toLowerCase()}</caption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="w-14">Rank</TableHead>
              <TableHead scope="col">Tenant</TableHead>
              <TableHead scope="col">Subdomain</TableHead>
              <TableHead scope="col" className="text-right">{METRIC_HEAD[metric]}</TableHead>
              <TableHead scope="col">Plan</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.tenantId}>
                <TableCell><RankCell rank={r.rank} /></TableCell>
                <TableCell className="max-w-[16rem] break-words font-medium">
                  {r.name}
                  {r.isDemo ? <Badge variant="outline" className="ml-2">Demo</Badge> : null}
                </TableCell>
                <TableCell className="break-all text-muted-foreground">{r.subdomain}</TableCell>
                <TableCell className="text-right tabular-nums">{(() => { const v = Number.isFinite(r.value) ? r.value : 0; return r.currency ? formatMinor(v, r.currency) : v.toLocaleString("en-US"); })()}</TableCell>
                <TableCell><Badge variant="secondary" className="capitalize">{r.plan}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
