// Seeds the 3 legal document types (terms/privacy/dpa) with standard template text
// (prisma/seed/legal-default-text.ts) so new environments render real, structured documents with a table of contents.
// Operator fields in [square brackets] and counsel review: see docs/LEGAL-TEMPLATE-NOTES.md.
import { LegalDocumentType } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { LEGAL_DEFAULTS } from "./legal-default-text";

const TYPES: LegalDocumentType[] = ["terms", "privacy", "dpa"];

export async function seedLegalDocuments() {
  const now = new Date();
  for (const type of TYPES) {
    const existing = await prisma.legalDocument.findFirst({
      where: { type, version: 1 },
    });
    if (existing) continue;

    await prisma.legalDocument.create({
      data: {
        type,
        version: 1,
        content: LEGAL_DEFAULTS[type],
        effectiveDate: now,
        isMaterialChange: false,
        publishedAt: now,
      },
    });
  }
}
