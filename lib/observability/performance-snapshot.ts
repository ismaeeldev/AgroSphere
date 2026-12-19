// Module 14.8 - Performance Budgets snapshot shown on /super-admin/observability (card slot 5). The SAME figures live in
// docs/performance-budgets.md; scripts/checks/check-perf-budgets.mts fails if the two drift (transcription-drift guard, 14.8 Pass I-3).
// HONESTY: no real HTTP load test has run. "in-process" rows are microbenchmarks with fake network (pure CPU cost of our
// code); "config" rows are verified static ceilings; "needs-load-test" rows have no measurement. Re-run cadence: after any
// significant architecture change and before each launch/staging load test (`npx tsx` benchmark script is documented in the doc).
export type BudgetStatus = "within" | "config" | "needs-load-test";
export interface BudgetRow {
  surface: string;
  target: string; // SRS 5.9a.1 p95 target
  ceiling: string; // SRS 5.9a.1 hard ceiling + degradation behaviour
  measured: string; // what was actually observed
  evidence: "in-process" | "config" | "none";
  status: BudgetStatus;
}

export const PERFORMANCE_SNAPSHOT = {
  measuredAt: "2026-11-08",
  method: "In-process microbenchmark (fake network, N=100-1000), static ceiling checks. Not a load test.",
  rows: [
    { surface: "Tenant resolution", ceiling: "N/A (Redis-backed)", target: "< 50 ms", measured: "p95 0.08 ms in-process (Redis REST faked, network excluded)", evidence: "in-process", status: "within" },
    { surface: "Proxy + CSP + edge limiter", ceiling: "N/A", target: "< 50 ms", measured: "p95 0.52 ms in-process", evidence: "in-process", status: "within" },
    { surface: "Storefront page render", ceiling: "N/A (cache-served)", target: "< 200 ms", measured: "Theme build p95 0.02 ms; full render not measured", evidence: "none", status: "needs-load-test" },
    { surface: "Catalog / category query", ceiling: "2 s - loading skeleton, never a blocked render", target: "< 300 ms", measured: "Bounded, indexed; DB latency not measured", evidence: "config", status: "needs-load-test" },
    { surface: "/api/checkout", ceiling: "10 s maxDuration - retryable error, never a silent hang", target: "< 1.5 s", measured: "maxDuration 10 s verified", evidence: "config", status: "config" },
    { surface: "/api/chat", ceiling: "30 s maxDuration - typing/streaming indicator throughout", target: "< 4 s first token", measured: "maxDuration 30 s; embeddings capped at 12 s; spike of 100 concurrent degrades cleanly (fakes)", evidence: "config", status: "config" },
    { surface: "/api/diagnose", ceiling: "45 s maxDuration - graceful try-again state", target: "< 6 s", measured: "maxDuration 45 s; vendor retries end at 40 s", evidence: "config", status: "config" },
    { surface: "Dashboard list views", ceiling: "3 s", target: "< 400 ms", measured: "All list queries bounded (take) with supporting indexes; latency not measured", evidence: "config", status: "needs-load-test" },
  ] satisfies BudgetRow[],
} as const;

export const BUDGET_STATUS_LABEL: Record<BudgetStatus, string> = {
  within: "Within budget (in-process)",
  config: "Ceiling verified",
  "needs-load-test": "Needs load test",
};
