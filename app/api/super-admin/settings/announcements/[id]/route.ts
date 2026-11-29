import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeAnnouncementHandlers } from "@/lib/platform-settings/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

const h = makeAnnouncementHandlers();
export const PATCH = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, async (req: Request, ...args: unknown[]) => {
  const { id } = await (args[0] as { params: Promise<{ id: string }> }).params;
  return h.PATCH(req, id);
}));
