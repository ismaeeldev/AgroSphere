import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withCsrfCheck } from "@/lib/csrf";
import { generateDraftToken, hashDraftToken, validateDraftToken } from "@/lib/draft-token";
import { DRAFT_COOKIE_NAME, DRAFT_COOKIE_OPTIONS } from "@/lib/draft-cookie";
import type { PlanTier } from "@/lib/plans";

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
  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "invalid_input", message: "Malformed request body.", retryable: false }, { status: 400 });
  }

  const fields = pickAllowedFields(body);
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
export const POST = withCsrfCheck(null, handler);
