import { makeDormantPreview } from "@/lib/platform-settings/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

export const GET = withErrorHandling(makeDormantPreview());
