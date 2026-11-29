import { NextRequest, NextResponse } from "next/server";
import { PREVIEW_COOKIE_NAME } from "@/lib/cms/preview-token";
import { withErrorHandling } from "@/lib/with-error-handling";

// Module 9.6 - "Exit preview" link in the preview banner: clears the cookie, back to the live site.
// Idempotent and harmless without auth (it only deletes a cookie), so no CSRF wrapper.
async function GETImpl(req: NextRequest) {
  const res = NextResponse.redirect(new URL("/", req.url), 303);
  res.cookies.set(PREVIEW_COOKIE_NAME, "", { path: "/", maxAge: 0 });
  return res;
}

export const GET = withErrorHandling(GETImpl);
