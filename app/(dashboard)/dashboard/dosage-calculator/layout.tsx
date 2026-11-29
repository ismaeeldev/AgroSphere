import { DosageTabs } from "@/components/dashboard/dosage/DosageTabs";

// Module 9.3 - shared header + sub-navigation for the three Dosage Calculator pages. Role gating
// is enforced by each page (guardDosagePage) and by every API route, not by this layout.
export default function DosageCalculatorLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading mb-1 text-xl font-semibold tracking-tight text-foreground">Dosage Calculator</h1>
        <p className="text-sm text-muted-foreground">
          Configure what powers your storefront Precision Dose Calculator.
        </p>
      </div>
      <DosageTabs />
      {children}
    </div>
  );
}
