"use client";

import { useEffect } from "react";
import { initClientObservability } from "@/lib/observability/sentry-client";

// 14.3: mounted once in the root layout ONLY when NEXT_PUBLIC_SENTRY_DSN is set. Renders nothing (no hydration surface).
export function SentryClientInit({ tenantId }: { tenantId: string | null }) {
  useEffect(() => {
    void initClientObservability({ tenantId }).catch(() => undefined);
  }, [tenantId]);
  return null;
}
