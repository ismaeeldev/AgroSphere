import { getPlatformStatus } from "@/lib/status-page";
import { withErrorHandling } from "@/lib/with-error-handling";

// Public, read-only platform status feed (local replacement for an external status provider; STATUS_PAGE_API_URL stays the optional
// override for the footer dot). Same data the /status page renders: synthetic check health, active warning/critical announcements that
// target every tenant, open SEV-1/2 incident titles. No tenant data, no PII, no cookies; the DB read is cached 60 s inside getPlatformStatus.
export const dynamic = "force-dynamic";
export const GET = withErrorHandling(async () => {
  const status = await getPlatformStatus();
  return new Response(JSON.stringify(status), {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=30, s-maxage=60", "Access-Control-Allow-Origin": "*" },
  });
});
