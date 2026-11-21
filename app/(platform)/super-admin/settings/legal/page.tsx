import { redirect } from "next/navigation";
import { guardSettingsPage } from "@/lib/platform-settings/page-guard";

// SRS 1.9 names `/super-admin/settings/legal` as the legal-pages editor while 2.5.4/2.8 place it under `/super-admin/settings/marketing`.
// The editor lives at the latter; this alias keeps the SRS-1.9 URL working (owner-only, like the editor itself).
export const dynamic = "force-dynamic";

export default async function Page() {
  await guardSettingsPage(["platform_owner"]);
  redirect("/super-admin/settings/marketing/legal");
}

export const metadata = { title: "Legal pages | AgroSphere" };
