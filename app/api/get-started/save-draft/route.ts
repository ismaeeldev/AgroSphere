import { subdomainRuleError } from "@/lib/reserved-subdomains";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withCsrfCheck } from "@/lib/csrf";
import { generateDraftToken, hashDraftToken, validateDraftToken } from "@/lib/draft-token";
import { DRAFT_COOKIE_NAME, DRAFT_COOKIE_OPTIONS } from "@/lib/draft-cookie";
import type { PlanTier } from "@/lib/plans";
import { withErrorHandling } from "@/lib/with-error-handling";
import { z } from "zod";
import { clientIp } from "@/lib/rate-limit/ip";
import { rateLimitedResponse } from "@/lib/rate-limit/response";
import { checkDraftSaveRateLimit } from "@/lib/get-started-rate-limit";
import { BodyTooLargeError, readBodyCapped } from "@/lib/rag/read-body";

// Server-side shape of a (partial) draft. The wizard's client-side zod is advisory only: this route is public, so a direct
// POST could store megabytes of text, a non-enum plan (Prisma enum error => 500) or a non-boolean declaration.
const MAX_DRAFT_BYTES = 16 * 1024;
const text = (max: number) => z.string().max(max).nullish();
const draftSchema = z.object({
  companyName: text(120),
  desiredSubdomain: text(63),
  ownerName: text(120),
  ownerEmail: z.union([z.literal(""), z.string().max(254).email()]).nullish(),
  businessCategory: text(80),
  businessRegistrationNumber: text(40),
  regulatoryDeclaration: z.boolean().nullish(),
  selectedPlan: z.enum(["startup", "standard", "business"]).nullish(),
});

const ALLOWED_FIELDS = [
  "companyName",
  "desiredSubdomain",
  "ownerName",
  "ownerEmail",
  "businessCategory",
  "businessRegistrationNumber",
  "regulatoryDeclaration",
  "selectedPlan",
] as const;

type DraftFieldUpdate = Partial<{
  companyName: string;
  desiredSubdomain: string;
  ownerName: string;
  ownerEmail: string;
  businessCategory: string;
  businessRegistrationNumber: string;
  regulatoryDeclaration: boolean;
  selectedPlan: PlanTier;
}>;

function pickAllowedFields(body: unknown): DraftFieldUpdate {
  const result: DraftFieldUpdate = {};
  if (typeof body !== "object" || body === null) return result;
  const record = body as Record<string, unknown>;
  for (const key of ALLOWED_FIELDS) {
    if (key in record) {
      // @ts-expect-error — narrow assignment is safe, each field's client-side Zod schema
      // validates shape before this route is ever called; this route trusts that upstream
      // validation and only guards against UNEXPECTED keys, not re-validating every type here.
      result[key] = record[key];
    }
  }
  return result;
}

// Saves the accumulated form state after EACH completed step (not just final submit), per SRS
// 1.5's draft-persistence requirement. Sets/refreshes the signed draft-token cookie on every
// call — refreshing here is what keeps an actively-progressing applicant's draft from ever
// hitting the 14-day inactivity expiry mid-session.
async function handler(req: NextRequest) {
  const rl = await checkDraftSaveRateLimit(clientIp(req.headers));
  if (!rl.allowed) return rateLimitedResponse(rl.retryAfterSeconds, "Too many requests — please slow down.") as NextResponse;

  let body: unknown = null;
  try {
    const { bytes } = await readBodyCapped(req, MAX_DRAFT_BYTES);
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    if (e instanceof BodyTooLargeError) {
      return NextResponse.json({ error: "payload_too_large", message: "The request is too large.", retryable: false }, { status: 413 });
    }
    body = null;
  }
  if (!body) {
    return NextResponse.json({ error: "invalid_input", message: "Malformed request body.", retryable: false }, { status: 400 });
  }

  const picked = pickAllowedFields(body);
  const parsed = draftSchema.safeParse(picked);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of parsed.error.issues) (fieldErrors[String(i.path[0] ?? "_form")] ??= []).push(i.message);
    return NextResponse.json({ error: "invalid_input", message: "Some details are invalid.", retryable: false, fieldErrors }, { status: 400 });
  }
  const fields = picked;
  if (fields.desiredSubdomain !== undefined && fields.desiredSubdomain !== null && fields.desiredSubdomain !== "") {
    const problem = subdomainRuleError(fields.desiredSubdomain);
    if (problem) return NextResponse.json({ error: "invalid_input", message: problem, retryable: false }, { status: 400 });
  }
  const existingRawToken = req.cookies.get(DRAFT_COOKIE_NAME)?.value;
  const existingDraft = existingRawToken ? await validateDraftToken(existingRawToken) : null;

  let rawToken: string;
  if (existingDraft) {
    rawToken = existingRawToken!;
    await prisma.tenantApplicationDraft.update({
      where: { id: existingDraft.id },
      data: { ...fields, lastActivityAt: new Date() },
    });
  } else {
    rawToken = generateDraftToken();
    await prisma.tenantApplicationDraft.create({
      data: { draftToken: hashDraftToken(rawToken), ...fields },
    });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(DRAFT_COOKIE_NAME, rawToken, DRAFT_COOKIE_OPTIONS);
  return res;
}

// null — this is a Marketing Site (root-domain) route with no tenant subdomain context; see
// lib/csrf.ts's verifyOriginMatchesMarketingRoot, which verifyOriginMatchesTenant(req, null)
// is equivalent to internally.
export const POST = withErrorHandling(withCsrfCheck(null, handler));
