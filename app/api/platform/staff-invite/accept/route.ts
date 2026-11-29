import { withCsrfCheck, PLATFORM_ONLY } from "@/lib/csrf";
import { makeAcceptInvite } from "@/lib/platform-settings/route-handlers";
import { withErrorHandling } from "@/lib/with-error-handling";

// Public (the invitee has no session): authorised only by possessing a valid single-use token. Platform root origin => withCsrfCheck(PLATFORM_ONLY, ...).
export const POST = withErrorHandling(withCsrfCheck(PLATFORM_ONLY, makeAcceptInvite()));
