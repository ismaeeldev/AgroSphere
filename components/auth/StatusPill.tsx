import type { ReactNode } from "react";

export function StatusPill({ tone = "neutral", live, mono, children }: { tone?: "neutral" | "ok" | "warn" | "danger"; live?: boolean; mono?: boolean; children: ReactNode }) {
  return (
    <span className="auth-pill" data-tone={tone} data-live={live ? "true" : undefined} data-mono={mono ? "true" : undefined}>
      <i aria-hidden="true" />
      {children}
    </span>
  );
}
