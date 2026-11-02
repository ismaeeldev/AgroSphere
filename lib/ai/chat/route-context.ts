import { NextResponse, type NextRequest } from "next/server";
import { getCachedTenant } from "@/lib/tenant-cache";
import { getStorefrontCustomer } from "@/lib/storefront/customer-session";
import { getOrSetAnonymousId } from "@/lib/guest-identity";
import type { ChatIdentity } from "./store";
import { isChatbotLive, resolveIdentity } from "./gate";

export type ChatRouteContext =
  | { ok: true; tenantId: string; identity: ChatIdentity; withCookies: (res: NextResponse) => NextResponse }
  | { ok: false; response: NextResponse };

export async function resolveChatRouteContext(req: NextRequest): Promise<ChatRouteContext> {
  const subdomain = req.headers.get("x-tenant-subdomain");
  const tenant = subdomain ? await getCachedTenant(subdomain) : null;
  if (!tenant || !isChatbotLive(tenant)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "chatbot_unavailable", message: "Not found.", retryable: false },
        { status: 404 },
      ),
    };
  }
  const customer = await getStorefrontCustomer(tenant.tenantId);
  // getOrSetAnonymousId writes a Set-Cookie onto the response it is given only when it had to mint a new id;
  // we hand it a scratch response and copy any cookie onto the real one.
  const scratch = NextResponse.next();
  const anonymousId = getOrSetAnonymousId(req, scratch);
  return {
    ok: true,
    tenantId: tenant.tenantId,
    identity: resolveIdentity(customer?.id, anonymousId),
    withCookies: (res) => {
      for (const c of scratch.cookies.getAll()) res.cookies.set(c);
      return res;
    },
  };
}
