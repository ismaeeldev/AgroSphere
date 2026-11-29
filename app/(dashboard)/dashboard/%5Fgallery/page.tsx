import { notFound } from "next/navigation";
import { UiGallery } from "@/components/dashboard/ui/UiGallery";

// Dev-only living gallery of dashboard components (docs/DASHBOARD-UI-STATES.md). Never served in production.
export const metadata = { title: "UI gallery" };

export default function GalleryPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <UiGallery />;
}
