/** Log-safe error summary: a StripeError carries request ids, headers and the raw body, so log only type/code/message. */
export function errSummary(err: unknown): string {
  const e = err as { type?: string; code?: string; message?: string } | null;
  return [e?.type, e?.code, String(e?.message ?? err).slice(0, 300)].filter(Boolean).join(" | ");
}
