import { guardSupportInboxPage } from "@/lib/support-inbox/page-guard";
import { SUPPORT_INBOX_PATH } from "@/lib/support-inbox/shared";
import { SupportInboxClient } from "@/components/dashboard/support-inbox/SupportInboxClient";

// Customer messages sent from the storefront contact form. tenant_owner / tenant_admin / order_manager.
// Distinct from /dashboard/support (tenant-to-AgroSphere tickets).
export default async function SupportInboxPage() {
  await guardSupportInboxPage(SUPPORT_INBOX_PATH);
  return <SupportInboxClient />;
}

export const metadata = { title: "Customer messages | AgroSphere" };
