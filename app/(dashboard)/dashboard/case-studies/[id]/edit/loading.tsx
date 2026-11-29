import { CaseStudyEditorSkeleton } from "@/components/dashboard/case-studies/CaseStudyEditorSkeleton";

export default function CaseStudyEditLoading() {
  return <CaseStudyEditorSkeleton isNew={false} label="Loading case study" />;
}
