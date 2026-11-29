import { makeLeaderboardGet } from "@/lib/platform-analytics/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

export const GET = withErrorHandling(makeLeaderboardGet());
