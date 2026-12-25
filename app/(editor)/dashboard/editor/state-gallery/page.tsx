import { notFound } from "next/navigation";
import { StateGallery } from "@/components/dashboard/editor/StateGallery";

// Dev-only state gallery (17.16 Master Prompt): every state of section 6 and every dialog of section 9, so screenshots are deterministic.
// Never served in production. Open one dialog with ?show=<id>.
export const metadata = { title: "Editor state gallery" };

export default async function StateGalleryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const sp = await searchParams;
  const show = Array.isArray(sp.show) ? sp.show[0] : sp.show;
  return <StateGallery show={show ?? null} />;
}
