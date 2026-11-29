import { guardCaseStudiesPage } from "@/lib/case-studies/page-guard";
import { CaseStudiesListClient } from "@/components/dashboard/case-studies/CaseStudiesListClient";

// Module 9.2 (SRS 3.7) - Case Studies list. content_manager / tenant_owner / tenant_admin only.
export default async function CaseStudiesPage() {
  await guardCaseStudiesPage();
  return <CaseStudiesListClient />;
}

export const metadata = { title: "Case studies | AgroSphere" };
