// SD-319: optional tracking number + carrier, set on the shipped transition and editable by staff afterwards.
// Plain text only (rendered as text nodes and escaped in email). Both optional; blank = cleared.
export const TRACKING_NUMBER_MAX = 64;
export const TRACKING_CARRIER_MAX = 40;
const hasControlChar = (t: string) => [...t].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);

export type TrackingInput = { trackingNumber: string | null; trackingCarrier: string | null };

export function parseTracking(raw: unknown): { ok: true; value: TrackingInput } | { ok: false; message: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const one = (v: unknown, max: number, label: string): { v: string | null } | { err: string } => {
    if (v === undefined || v === null) return { v: null };
    if (typeof v !== "string") return { err: `${label} must be text.` };
    const t = v.trim();
    if (t === "") return { v: null };
    if (t.length > max) return { err: `${label} can be at most ${max} characters.` };
    if (hasControlChar(t)) return { err: `${label} contains invalid characters.` };
    return { v: t };
  };
  const n = one(r.trackingNumber, TRACKING_NUMBER_MAX, "Tracking number");
  if ("err" in n) return { ok: false, message: n.err };
  const c = one(r.trackingCarrier, TRACKING_CARRIER_MAX, "Carrier");
  if ("err" in c) return { ok: false, message: c.err };
  return { ok: true, value: { trackingNumber: n.v, trackingCarrier: c.v } };
}
