import { PageHeader } from "@/components/dashboard/PageHeader";
import { DosageTabs } from "@/components/dashboard/dosage/DosageTabs";

// Module 9.3 - shared header + sub-navigation for the three Dosage Calculator pages. Role gating
// is enforced by each page (guardDosagePage) and by every API route, not by this layout.
export default function DosageCalculatorLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader className="pb-0" title="Dosage Calculator" description="Configure what powers your storefront Precision Dose Calculator." />
      <DosageTabs />
      {children}
    </div>
  );
}
