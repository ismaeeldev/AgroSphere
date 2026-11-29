import { guardSubscribersPage } from "@/lib/newsletter/page-guard";
import { SUBSCRIBERS_PATH } from "@/lib/newsletter/shared";
import { SubscribersClient } from "@/components/dashboard/subscribers/SubscribersClient";

// Marketing > Subscribers: the storefront newsletter list (double opt-in). tenant_owner / tenant_admin, every plan (same as Customers).
export default async function SubscribersPage() {
  await guardSubscribersPage(SUBSCRIBERS_PATH);
  return <SubscribersClient />;
}

export const metadata = { title: "Subscribers | AgroSphere" };
