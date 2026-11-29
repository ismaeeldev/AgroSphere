// F-1085: optional, fixed list of reasons a customer can give when cancelling (no free text, so nothing personal is stored).
export const CANCEL_REASONS = [
  { value: "changed_mind", label: "Changed my mind" },
  { value: "found_cheaper", label: "Found a better price elsewhere" },
  { value: "ordered_by_mistake", label: "Ordered by mistake" },
  { value: "delivery_too_slow", label: "Delivery will take too long" },
  { value: "other", label: "Other" },
] as const;

export type CancelReason = (typeof CANCEL_REASONS)[number]["value"];

export function parseCancelReason(v: unknown): CancelReason | null {
  return CANCEL_REASONS.find((r) => r.value === v)?.value ?? null;
}

export function cancelReasonLabel(v: string): string {
  return CANCEL_REASONS.find((r) => r.value === v)?.label ?? "Other";
}
