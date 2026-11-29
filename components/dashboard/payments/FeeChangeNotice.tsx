import { cookies } from "next/headers";
import { FeeChangeNoticeCard } from "./FeeChangeNoticeCard";
import { FEE_NOTICE_COOKIE } from "./fee-notice-cookie";

/**
 * One-time notice that AgroSphere no longer takes a percentage of sales. Server component: it reads the dismissal cookie, so the
 * notice is in (or absent from) the first HTML and the page never shifts after hydration. `tenantId` is kept for the call sites;
 * the cookie is already scoped to the tenant host.
 */
export async function FeeChangeNotice({ className }: { tenantId?: string; className?: string }) {
  const jar = await cookies();
  if (jar.get(FEE_NOTICE_COOKIE)?.value === "1") return null;
  return <FeeChangeNoticeCard className={className} />;
}
