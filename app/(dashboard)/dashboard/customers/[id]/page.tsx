import { guardCustomersPage } from "@/lib/customers/page-guard";
import { CUSTOMERS_PATH } from "@/lib/customers/shared";
import { CustomerDetailClient } from "@/components/dashboard/customers/CustomerDetailClient";

// Module 9.4 (SRS 3.9.0a) - Customer detail. tenant_owner / tenant_admin only.
export default async function CustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await guardCustomersPage(CUSTOMERS_PATH);
  const { id } = await params;
  return <CustomerDetailClient customerId={id} />;
}

export const metadata = { title: "Customer | AgroSphere" };
