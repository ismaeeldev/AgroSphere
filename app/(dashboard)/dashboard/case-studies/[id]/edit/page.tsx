import { notFound } from "next/navigation";
import { withTenantContext } from "@/lib/auth-db";
import { guardCaseStudiesPage } from "@/lib/case-studies/page-guard";
import { CASE_STUDY_INCLUDE, toDetailDTO } from "@/lib/case-studies/route-guard";
import { CaseStudyEditorClient } from "@/components/dashboard/case-studies/CaseStudyEditorClient";

export default async function EditCaseStudyPage({ params }: { params: Promise<{ id: string }> }) {
  const tenantId = await guardCaseStudiesPage();
  const { id } = await params;
  const row = await withTenantContext(tenantId, (tx) => tx.caseStudy.findFirst({ where: { id, tenantId }, include: CASE_STUDY_INCLUDE }));
  if (!row) notFound();
  // key forces a fresh editor (and fresh form state) when navigating between two case studies.
  return <CaseStudyEditorClient key={row.id} initial={toDetailDTO(row)} />;
}

export const metadata = { title: "Edit case study | AgroSphere" };
