// 17.13 / 17.11 Pages tab (pure): inline error mapping for create / rename / duplicate, and a response classifier. No React, no DOM, no network.
import { checkSlug, checkTitle, suggestSlug } from "@/lib/cms/custom-pages-shared";
import { errorCode, type ApiResult } from "./api-client";
import type { StringId } from "./strings";

export type SlugErrorCode = "slug_invalid" | "slug_reserved" | "slug_taken" | "plan_limit";
export const SLUG_ERROR_COPY: Record<SlugErrorCode, StringId> = {
  slug_invalid: "pages.err.slugInvalid",
  slug_reserved: "pages.err.slugReserved",
  slug_taken: "pages.err.slugTaken",
  plan_limit: "pages.err.planLimit",
};

export type PageFormCheck = { ok: true; title: string; slug: string } | { ok: false; field: "title" | "slug"; code: SlugErrorCode | "title_invalid" };

/** Client-side first pass (the server stays the authority and answers the same codes). */
export function checkPageForm(title: string, slug: string): PageFormCheck {
  const ti = checkTitle(title);
  if (!ti.ok) return { ok: false, field: "title", code: "title_invalid" };
  const sl = checkSlug(slug || suggestSlug(title));
  if (!sl.ok) return { ok: false, field: "slug", code: sl.code };
  return { ok: true, title: ti.title, slug: sl.slug };
}

export type PageOpOutcome = { kind: "ok" } | { kind: "slug"; code: SlugErrorCode } | { kind: "needs_confirm" } | { kind: "error" };
export function classifyPageOp(r: ApiResult): PageOpOutcome {
  if (r.ok) return { kind: "ok" };
  const code = errorCode(r);
  if (code === "slug_invalid" || code === "slug_reserved" || code === "slug_taken" || code === "plan_limit") return { kind: "slug", code };
  if (code === "in_use") return { kind: "needs_confirm" };
  return { kind: "error" };
}
