import { redirect } from "next/navigation";

// The sidebar "Analytics" entry: the analytics dashboard IS the /super-admin landing page (Module 13.2).
export default function AnalyticsRedirect() {
  redirect("/super-admin");
}

export const metadata = { title: "Platform analytics | AgroSphere" };
