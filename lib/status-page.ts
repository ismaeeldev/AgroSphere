// Status-page indicator check, per SRS 1.10/Module 4.1's spec: Module 0.13's status-page
// provider was never actually provisioned (no real status.agrosphere.com URL/API exists yet) —
// rather than fake an "Operational" dot that can't reflect real status, this returns null, and
// MarketingFooter renders a plain text link with no dot in that case.
//
// When a real provider exists, implement the check here using Next.js's `fetch` with
// `next: { revalidate: 60 }` (ISR-style caching) so it is NEVER fetched directly on every page
// render — every Marketing Site page load making an uncached outbound call to a third-party
// status API would be a real, avoidable cost/latency concern for data that doesn't need
// sub-minute freshness.
export type StatusIndicator = { operational: boolean } | null;

export async function getStatusIndicator(): Promise<StatusIndicator> {
  const statusApiUrl = process.env.STATUS_PAGE_API_URL;
  if (!statusApiUrl) return null;

  try {
    const res = await fetch(statusApiUrl, { next: { revalidate: 60 } });
    if (!res.ok) return null;
    const data = await res.json();
    return { operational: Boolean(data.operational) };
  } catch {
    // A failed/unreachable status check must never break the page it's rendered on — fall back
    // to the plain-link-no-dot state, same as "no provider configured."
    return null;
  }
}
