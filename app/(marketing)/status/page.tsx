import type { Metadata } from "next";
import { withSeo } from "@/lib/seo/marketing-meta";
import { getPlatformStatus } from "@/lib/status-page";
import { PlatformStatusView } from "@/components/marketing/PlatformStatusView";

export const dynamic = "force-dynamic"; // data is cached 60s inside getPlatformStatus (no per-request DB reads, no build-time reads)

export const metadata: Metadata = withSeo("/status", {
  title: "System status",
  description: "Live health of AgroSphere checkout, AI chat and crop diagnosis.",
});

export default async function StatusPage() {
  return <PlatformStatusView status={await getPlatformStatus()} />;
}
