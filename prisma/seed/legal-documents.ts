// Seeds the 3 legal document types (terms/privacy/dpa) with a clearly-labeled PLACEHOLDER —
// NOT real legal text. Real legal text must come from actual counsel; see
// docs/master-guide/04-marketing-site/4.9-legal-pages.md's Manual Instructions. This placeholder
// exists only so the 3 pages render something on first load instead of crashing on an empty
// query — it is deliberately NOT plausible-sounding legal prose, so nobody mistakes it for real
// terms if they skim the page.
import { LegalDocumentType } from "@prisma/client";
import { prisma } from "../../lib/prisma";

const PLACEHOLDER_CONTENT =
  "[PLACEHOLDER — awaiting real legal text from counsel, see docs/master-guide/04-marketing-site/4.9-legal-pages.md Manual Instructions]";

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
        content: PLACEHOLDER_CONTENT,
        effectiveDate: now,
        isMaterialChange: false,
        publishedAt: now,
      },
    });
  }
}
