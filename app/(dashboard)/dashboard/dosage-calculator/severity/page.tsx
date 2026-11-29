import { guardDosagePage } from "@/lib/dosage/page-guard";
import { SeverityClient } from "@/components/dashboard/dosage/SeverityClient";

// Module 9.3 (SRS 3.8.3) - Severity Multipliers: exactly three fixed rows.
export default async function DosageSeverityPage() {
  await guardDosagePage();
  return <SeverityClient />;
}

export const metadata = { title: "Dosage severity | AgroSphere" };
