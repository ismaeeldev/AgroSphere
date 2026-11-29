import { redirect } from "next/navigation";

// SRS 3.15 route-map alias: the dosage-calculator configuration lives at /dashboard/dosage-calculator (Module 9.3).
export default function CalculatorConfigAlias() {
  redirect("/dashboard/dosage-calculator");
}
