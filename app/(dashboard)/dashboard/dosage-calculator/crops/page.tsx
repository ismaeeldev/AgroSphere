import { guardDosagePage } from "@/lib/dosage/page-guard";
import { CropsClient } from "@/components/dashboard/dosage/CropsClient";

// Module 9.3 (SRS 3.8.1) - Crop List. product_manager / tenant_owner / tenant_admin only.
export default async function DosageCropsPage() {
  await guardDosagePage();
  return <CropsClient />;
}

export const metadata = { title: "Dosage crops | AgroSphere" };
