// Module 14.2 - the ONE shared helper that maps a parsed API error to form fields (SRS 5.22a.2:
// validation errors render inline under the offending field, never as a toast). Driven by the
// standard shape, not per-form invention: (1) `fieldErrors` {field: string[]} (withErrorHandling's
// Zod mapping), (2) top-level `field` (endpoint-specific single-field errors), (3) the form's own
// `fieldMap` from error CODE to field name (e.g. { invalid_sku_format: "sku" }).
import { getErrorClassBehavior, parseApiError, withRetryWait, type ApiError } from "./api-error";

export type FieldMap = Record<string, string>;

export interface MappedFormError {
  /** field name -> message, for inline display under the input */
  fields: Record<string, string>;
  /** message to show in a toast / banner when nothing mapped to a field (undefined when fields is non-empty) */
  toast?: string;
  /** auth/session errors: the caller should redirect to login instead of toasting */
  redirect: boolean;
  /** vendor failure: show an inline "Try again" action (never auto-retry) */
  retryAction: boolean;
  error: ApiError;
}

export function mapApiErrorToFields(err: unknown, fieldMap: FieldMap = {}): MappedFormError {
  const e = parseApiError(err);
  const fields: Record<string, string> = {};
  const fe = e.fieldErrors;
  if (fe && typeof fe === "object") {
    for (const [k, v] of Object.entries(fe as Record<string, unknown>)) {
      const first = Array.isArray(v) ? v.find((m) => typeof m === "string") : typeof v === "string" ? v : undefined;
      if (first) fields[k] = first as string;
    }
  }
  if (typeof e.field === "string" && e.field && !fields[e.field]) fields[e.field] = e.message;
  const mapped = fieldMap[e.error];
  if (mapped && !fields[mapped]) fields[mapped] = e.message;
  const behavior = getErrorClassBehavior(e).displayAs;
  const hasFields = Object.keys(fields).length > 0;
  return {
    fields,
    toast: hasFields ? undefined : withRetryWait(e),
    redirect: !hasFields && behavior === "redirect",
    retryAction: !hasFields && behavior === "retry-action",
    error: e,
  };
}
