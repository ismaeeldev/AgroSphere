import { NonRetriableError } from "inngest";

// Stable failureReason vocabulary. The code is stored in TenantDocument.failureReason as
// "<code>::<detail>"; the UI only ever shows FAILURE_COPY[code], never the raw detail.
export const FAILURE_COPY = {
  unreadable: "We couldn't read this file. It may be corrupt. Upload a fresh copy.",
  no_text: "No readable text was found. Scanned or image-only files aren't supported yet (no OCR). Upload a text-based version.",
  encrypted: "This file is password-protected. Remove the password and upload it again.",
  too_many_pages: "This document has too many pages. Split it into smaller files and upload them separately.",
  too_much_text: "This document contains too much text. Split it into smaller files.",
  too_many_chunks: "This document is too large to index. Split it into smaller files.",
  unsafe_archive: "This file looks unsafe (its contents expand far beyond its size) and was rejected.",
  unsupported: "This file type isn't supported. Use PDF, DOC or DOCX.",
  budget: "The daily AI usage budget was reached. Use Retry after the budget resets; finished work is kept.",
  ai_unavailable: "The AI service was unavailable. Use Retry in a few minutes; finished work is kept.",
  ai_rejected: "The AI service could not process part of this document. Try a simpler file.",
  needs_reindex: "This document was built with an older embedding model, so it is paused for answers. Use Re-index to rebuild it; nothing is lost.",
  trial_budget: "The free trial document-reading budget is used up. Connect your own OpenAI key in AI settings, then use Retry.",
  stalled: "Processing stalled and was stopped. Use Retry.",
  enqueue: "Processing could not be started. Use Retry.",
  unknown: "Processing failed. Use Retry, and contact support if it keeps happening.",
} as const;
export type FailureCode = keyof typeof FAILURE_COPY;

/** Non-retryable pipeline failure; the message carries the code so it survives Inngest serialisation. */
export class RagFailure extends NonRetriableError {
  readonly code: FailureCode;
  constructor(code: FailureCode, detail = "") {
    super(`${code}::${detail}`.slice(0, 300));
    this.code = code;
  }
}

export function encodeFailure(code: FailureCode, detail = ""): string {
  return `${code}::${detail}`.slice(0, 500);
}

/** Maps any stored/raised reason to a code. Raw vendor errors become "unknown" (never shown). */
export function failureCodeOf(reason: string | null | undefined): FailureCode {
  const m = /^([a-z_]+)::/.exec(reason ?? "");
  return m && m[1] in FAILURE_COPY ? (m[1] as FailureCode) : "unknown";
}
export function friendlyFailure(reason: string | null | undefined): string {
  return FAILURE_COPY[failureCodeOf(reason)];
}
