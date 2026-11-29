import type { Prisma } from "@prisma/client";
import { DOSAGE_UNIT_SYMBOLS, SEVERITY_LABELS, type DosageUnitValue, type SeverityLevel } from "@/lib/dosage/shared";
import { formatNumber } from "@/lib/dosage/area-param";
import { isGuidanceVerified } from "@/lib/dosage/plan";
import { getSeverityMultiplier, TENANT_SEVERITY_SELECT } from "@/lib/dosage/severity";
import { FOLLOWUP_REMINDER, type FollowupAnswers, type FollowupProductAdvice, type FollowupResult } from "./shared";

// RAG-2 - turns the stored diagnosis + the two answers into refined, tenant-data-only advice. No model call, no Kindwise call:
// products come from the request's stored recommendedProductIds (re-checked live), the dose from ProductDosageConfig x the
// tenant's own severity multiplier, the waiting time only if the store wrote one in the dosage / product text.

const SEVERITY_BY_EXTENT: Record<string, SeverityLevel> = { few: "low", part: "moderate", most: "severe" };

const INTERVAL_RE = /(pre-?harvest|harvest interval|safety interval|waiting (?:period|time)|re-?entry|\bPHI\b|\bREI\b)/i;

// F-3324: a sentence that says there is NO waiting time, or only mentions PHI in passing, is not the product's interval.
const NEGATION_RE = /\b(no|not|none|never|without|don'?t|do not|does not|isn'?t|nil|n\/a|confuse|unless)\b/i;
// F-3324: the sentence must state a duration ("24 h", "7 days", "2-3 weeks").
const DURATION_RE = /\d+(?:\s*[-–]\s*\d+)?\s*(?:h|hr|hrs|hour|hours|day|days|week|weeks|wk|wks)\b/i;

/** F-3324: the interval shown is only the store's STRUCTURED value (pre-harvest days, re-entry hours), never a sentence mined from text. Pure. */
export function structuredInterval(cfg: { preHarvestDays: number | null; reentryHours: number | null } | null | undefined): string | null {
  if (!cfg) return null;
  const parts: string[] = [];
  if (cfg.preHarvestDays != null) parts.push(`Pre-harvest interval: ${cfg.preHarvestDays} ${cfg.preHarvestDays === 1 ? "day" : "days"}`);
  if (cfg.reentryHours != null) parts.push(`Re-entry: ${cfg.reentryHours} ${cfg.reentryHours === 1 ? "hour" : "hours"}`);
  return parts.length ? `${parts.join(". ")}.` : null;
}

/** First sentence of the store's own text that states a waiting time (a number and a unit, not negated); null if the store never wrote one. */
export function extractSafetyInterval(...texts: Array<string | null | undefined>): string | null {
  for (const t of texts) {
    if (!t) continue;
    for (const sentence of t.split(/(?<=[.!?\n])\s+/)) {
      if (INTERVAL_RE.test(sentence) && DURATION_RE.test(sentence) && !NEGATION_RE.test(sentence)) {
        const s = sentence.replace(/\s+/g, " ").trim();
        if (s) return s.slice(0, 160);
      }
    }
  }
  return null;
}

/**
 * F-3322: the follow-up shows a per-acre figure only from VERIFIED guidance and never above the label maximum (the same two rules the dose
 * calculator applies). The request stores no crop, so the figure is before the crop adjustment and the card says to use the calculator.
 */
export function followupDose(
  cfg: { baseDoseValue: number; baseDoseUnit: string; maxDoseValue: number | null; guidanceSource: string | null; guidanceVerifiedAt: Date | null } | null,
  sevMult: number,
): { text: string; capped: boolean } | null {
  if (!cfg || !isGuidanceVerified({ guidanceSource: cfg.guidanceSource, guidanceVerifiedAt: cfg.guidanceVerifiedAt ? cfg.guidanceVerifiedAt.toISOString() : null, maxDoseValue: cfg.maxDoseValue })) return null;
  const requested = cfg.baseDoseValue * sevMult;
  if (!Number.isFinite(requested) || requested <= 0) return null;
  const capped = cfg.maxDoseValue !== null && requested > cfg.maxDoseValue;
  const perAcre = capped ? (cfg.maxDoseValue as number) : requested;
  return { text: `${formatNumber(perAcre)} ${DOSAGE_UNIT_SYMBOLS[cfg.baseDoseUnit as DosageUnitValue]} per acre`, capped };
}

export function safetyNotesFor(answers: FollowupAnswers): string[] {
  const notes: string[] = [];
  if (answers.stage === "harvest") notes.push("Your crop is close to harvest. Check the waiting time on the label before you spray.");
  if (answers.stage === "flowering") notes.push("Your crop is flowering. Bees may be nearby. Spray in the evening and read the label.");
  if (answers.spray === "yes") notes.push("You sprayed recently. Do not mix products. Wait the time on the label before you spray again.");
  if (answers.spray === "unsure") notes.push("If you are not sure what you sprayed, ask a field officer before you spray again.");
  if (answers.weather === "wet") notes.push("Do not spray just before rain. Wait for dry leaves.");
  if (answers.weather === "hot") notes.push("Spray early morning or late evening, not in the heat.");
  if (answers.extent === "most") notes.push("Most of the field is hurt. A field officer can look at it with you.");
  return notes;
}

export async function buildFollowupResult(
  tx: Prisma.TransactionClient,
  tenantId: string,
  request: { recommendedProductIds: string[]; diseaseName: string | null },
  answers: FollowupAnswers,
): Promise<FollowupResult> {
  const severity: SeverityLevel = SEVERITY_BY_EXTENT[answers.extent ?? ""] ?? "moderate";
  const ids = request.recommendedProductIds.slice(0, 6);
  const [rows, tenant] = await Promise.all([
    ids.length
      ? tx.product.findMany({
          where: { id: { in: ids }, tenantId, isActive: true, archivedAt: null },
          select: {
            id: true,
            name: true,
            description: true,
            price: true,
            currency: true,
            images: true,
            dosageConfig: { select: { baseDoseValue: true, baseDoseUnit: true, description: true, maxDoseValue: true, guidanceSource: true, guidanceVerifiedAt: true, preHarvestDays: true, reentryHours: true } },
          },
        })
      : Promise.resolve([]),
    tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: TENANT_SEVERITY_SELECT }),
  ]);
  const sevMult = getSeverityMultiplier(tenant, severity);
  const order = new Map(ids.map((id, i) => [id, i]));
  const products: FollowupProductAdvice[] = rows
    .sort((a, b) => Number(!!b.dosageConfig) - Number(!!a.dosageConfig) || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    .slice(0, 3)
    .map((p) => {
      const cfg = p.dosageConfig;
      const fd = followupDose(cfg ? { baseDoseValue: cfg.baseDoseValue.toNumber(), baseDoseUnit: cfg.baseDoseUnit, maxDoseValue: cfg.maxDoseValue?.toNumber() ?? null, guidanceSource: cfg.guidanceSource, guidanceVerifiedAt: cfg.guidanceVerifiedAt } : null, sevMult);
      return {
        id: p.id,
        name: p.name,
        price: p.price.toString(),
        currency: p.currency,
        image: p.images[0] ?? null,
        dose: fd ? fd.text : null,
        doseBasis: cfg ? (fd ? `Damage level: ${SEVERITY_LABELS[severity].toLowerCase()}${fd.capped ? ", limited to the label maximum" : ""}. This is before any crop adjustment: use the dose calculator for your crop and field size.` : "The store has not verified a dose for this product yet. Ask the store for the right amount.") : null,
        safetyInterval: structuredInterval(cfg),
        calculatorHref: cfg ? "/precision-dose" : null,
      };
    });
  const top = products[0];
  return {
    headline: top ? `Best match for your field: ${top.name}` : "We could not find a matching product in stock",
    products,
    safetyNotes: safetyNotesFor(answers),
    reminder: FOLLOWUP_REMINDER,
  };
}
