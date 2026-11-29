import { guardCaseStudiesPage } from "@/lib/case-studies/page-guard";
import { CaseStudyEditorClient } from "@/components/dashboard/case-studies/CaseStudyEditorClient";

export default async function NewCaseStudyPage() {
  await guardCaseStudiesPage();
  return <CaseStudyEditorClient />;
}

export const metadata = { title: "New case study | AgroSphere" };
