"use client";

import { useRouter } from "next/navigation";
import { ObservabilityView } from "./ObservabilityView";
import type { CspSummary } from "@/lib/csp-reports";
import type { RetentionSummary } from "@/lib/retention/summary";
import type { BackupSummary } from "@/lib/backup/run";
import type { ObservabilityData } from "@/lib/observability/incidents";

export function ObservabilityClient({ data, loadError, csp, retention, backup }: { data: ObservabilityData | null; loadError: boolean; csp?: CspSummary | null; retention?: RetentionSummary | null; backup?: BackupSummary | null }) {
  const router = useRouter();
  return <ObservabilityView data={data} loadError={loadError} csp={csp} retention={retention} backup={backup} refresh={() => router.refresh()} />;
}
