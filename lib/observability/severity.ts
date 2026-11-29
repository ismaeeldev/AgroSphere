// Module 14.3 (SRS 5.11.3) - the SEV-1/2/3 classification as data + a pure classifier. The operational process lives in
// docs/incident-response.md; this file is the single code-side source so the alert emails, the incident log and the doc
// cannot drift (tests assert the doc mentions each SLA below).
export type Severity = "sev1" | "sev2" | "sev3";
export const SEVERITIES: readonly Severity[] = ["sev1", "sev2", "sev3"];

export interface SeverityPolicy {
  label: string;
  meaning: string;
  paging: string;
  responseTarget: string;
  statusPage: string;
  tenantNotice: boolean;
  postmortem: string;
}

export const SEVERITY_POLICY: Record<Severity, SeverityPolicy> = {
  sev1: {
    label: "SEV-1",
    meaning: "Platform-wide outage or data-integrity risk (checkout/chat/diagnose failing platform-wide, suspected tenant-isolation breach, database unavailable).",
    paging: "Immediate page to on-call (platform_owner / platform_staff)",
    responseTarget: "Acknowledge immediately; status page updated within 15 minutes",
    statusPage: "Required within 15 minutes",
    tenantNotice: true,
    postmortem: "Required within 5 business days of resolution",
  },
  sev2: {
    label: "SEV-2",
    meaning: "Single-tenant-impacting or degraded, not down (one tenant's Stripe account restricted, AI cost anomaly suggesting a compromised account, elevated error rate on one route).",
    paging: "Paged during business hours",
    responseTarget: "Next-business-day response otherwise",
    statusPage: "Not required unless it becomes SEV-1",
    tenantNotice: true,
    postmortem: "Required only if it involved farmer-facing data exposure",
  },
  sev3: {
    label: "SEV-3",
    meaning: "Non-urgent bug or degraded non-critical feature.",
    paging: "No paging; normal support-ticket triage",
    responseTarget: "Normal triage",
    statusPage: "Not required",
    tenantNotice: false,
    postmortem: "Not required",
  },
};

export interface IncidentSignal {
  /** Where the problem was observed. */
  source: "synthetic_check" | "cost_anomaly" | "stripe_restriction" | "route_error_rate" | "tenant_isolation" | "database" | "support_ticket" | "other";
  scope?: "platform_wide" | "single_tenant" | "single_route" | "non_critical";
  dataIntegrityRisk?: boolean;
}

/** SRS 5.11.3's table as a function. Data-integrity risk and platform-wide scope are always SEV-1. */
export function classifySeverity(s: IncidentSignal): Severity {
  if (s.dataIntegrityRisk || s.source === "tenant_isolation" || s.source === "database") return "sev1";
  if (s.source === "synthetic_check") return "sev1"; // the 3 synthetic paths run on shared code: failing = platform-wide
  if (s.scope === "platform_wide") return "sev1";
  if (s.source === "cost_anomaly" || s.source === "stripe_restriction" || s.source === "route_error_rate") return "sev2";
  if (s.scope === "single_tenant" || s.scope === "single_route") return "sev2";
  return "sev3";
}

/** A postmortem is mandatory for every SEV-1 and for a SEV-2 that exposed farmer-facing data. */
export function postmortemRequired(sev: Severity, farmerDataExposed = false): boolean {
  return sev === "sev1" || (sev === "sev2" && farmerDataExposed);
}

/** SRS 5.11.3: SEV-1, or a SEV-2 involving a specific tenant's data, triggers the tenant notification. */
export function tenantNoticeRequired(sev: Severity, involvesTenantData = false): boolean {
  return sev === "sev1" || (sev === "sev2" && involvesTenantData);
}
