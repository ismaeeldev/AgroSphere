// F-2763: safety lines that must travel with a shared or printed dose plan (a worker may never open the page).
export interface SafetyFields {
  ppeNotes?: string | null;
  reentryHours?: number | null;
  maxApplicationsPerSeason?: number | null;
  restrictedUse?: boolean | null;
}

export function safetySummaryLines(c: SafetyFields): string[] {
  const out: string[] = [];
  if (c.restrictedUse) out.push("Restricted-use product: only a licensed applicator may use it.");
  const ppe = c.ppeNotes?.trim();
  if (ppe) out.push(`Wear: ${ppe.slice(0, 300)}`);
  if (typeof c.reentryHours === "number" && c.reentryHours > 0) out.push(`Do not re-enter the field for ${c.reentryHours} hours after spraying`);
  if (typeof c.maxApplicationsPerSeason === "number" && c.maxApplicationsPerSeason > 0) out.push(`Label limit: at most ${c.maxApplicationsPerSeason} application${c.maxApplicationsPerSeason === 1 ? "" : "s"} per season`);
  return out;
}
