import { guardCustomersPage } from "@/lib/customers/page-guard";
import { CUSTOMERS_PATH } from "@/lib/customers/shared";
import { CustomersListClient } from "@/components/dashboard/customers/CustomersListClient";

// Module 9.4 (SRS 3.9.0) - Customers list. tenant_owner / tenant_admin only (documented SRS-gap-fill).
export default async function CustomersPage() {
  await guardCustomersPage(CUSTOMERS_PATH);
  return <CustomersListClient />;
}
