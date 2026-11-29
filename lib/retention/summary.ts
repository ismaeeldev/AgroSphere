// Module 14.5 - read side for the "Data Lifecycle" card (slot 4) on /super-admin/observability. Platform-context RLS only.
import { withPlatformContext } from "@/lib/auth-db";
import type { CategoryResult } from "./sweep";

export interface RetentionSummary {
  lastRun: {
    id: string;
    startedAt: string;
    finishedAt: string | null;
    status: string;
    dryRun: boolean;
    results: CategoryResult[];
  } | null;
  stale: boolean; // no completed run for more than 36h: the daily job is not running
}

export async function getRetentionSummary(now = new Date()): Promise<RetentionSummary> {
  const row = await withPlatformContext((tx) => tx.dataRetentionRun.findFirst({ where: { dryRun: false }, orderBy: { startedAt: "desc" } }));
  if (!row) return { lastRun: null, stale: false };
  const results = (Array.isArray(row.results) ? row.results : []) as unknown as CategoryResult[];
  return {
    lastRun: { id: row.id, startedAt: row.startedAt.toISOString(), finishedAt: row.finishedAt?.toISOString() ?? null, status: row.status, dryRun: row.dryRun, results },
    stale: now.getTime() - row.startedAt.getTime() > 36 * 3_600_000,
  };
}
