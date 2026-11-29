import { Prisma } from "@prisma/client";

// Single shared DiagnosisRequest anonymization routine (Module 14.5 + Module 10.5). 10.5 was built first; the 24-month
// retention sweep reuses THIS helper so the two paths can never drift. diagnosis_request_identity_xor forbids both
// userId and anonymousId being NULL, so "removing the identity link" is: userId -> NULL and anonymousId -> an `erased-<uuid>`
// tombstone (an already-erased tombstone is kept as is, so re-running is a harmless no-op). Disease, confidence, category,
// resultingOrderId and every other analytics field are never touched.
export const ERASED_ANON_PREFIX = "erased-";

/** Tx-level, ids-batched UPDATE. `clearImage` additionally nulls imageUrl (retention sweep only). Returns rows updated. */
export async function anonymizeDiagnosisRows(
  tx: Prisma.TransactionClient,
  ids: string[],
  opts: { clearImage: boolean },
): Promise<number> {
  if (ids.length === 0) return 0;
  // RAG-2: the guided follow-up answers (crop stage, spray history, weather) belong to the request: gone with its identity link.
  await tx.$executeRaw`DELETE FROM "DiagnosisFollowup" WHERE "diagnosisRequestId" = ANY(${ids}::text[])`;
  const imageSet = opts.clearImage ? Prisma.sql`"imageUrl" = NULL,` : Prisma.empty;
  return tx.$executeRaw`
    UPDATE "DiagnosisRequest"
    SET ${imageSet}
        "userId" = NULL,
        "anonymousId" = CASE WHEN "anonymousId" LIKE 'erased-%' THEN "anonymousId" ELSE 'erased-' || gen_random_uuid()::text END
    WHERE "id" = ANY(${ids}::text[])`;
}
