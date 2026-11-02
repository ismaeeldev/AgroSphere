import { withTenantContext } from "@/lib/auth-db";
import { escapeHtml, sendEmailOrThrow } from "@/lib/resend";

export type MailFn = (p: { to: string; subject: string; html: string }) => Promise<unknown>;

/**
 * State transition used by the human-review step (Module 11.4 builds the reviewer UI): a flagged or
 * pending_review document becomes the terminal `rejected` state (distinct from `failed`), the reason
 * is stored on the row and emailed to the uploader. A corrected version is ALWAYS a new upload
 * (new TenantDocument row); a rejected row is never edited back or reused.
 */
export async function rejectDocument(
  tenantId: string,
  documentId: string,
  reason: string,
  mail: MailFn = sendEmailOrThrow,
): Promise<{ ok: boolean; emailed: boolean }> {
  const cleanReason = reason.trim().slice(0, 1000);
  const row = await withTenantContext(tenantId, async (tx) => {
    const res = await tx.tenantDocument.updateMany({
      where: { id: documentId, tenantId, status: { in: ["pending_review", "flagged"] } },
      data: { status: "rejected", rejectionReason: cleanReason },
    });
    if (res.count !== 1) return null;
    return tx.tenantDocument.findFirst({
      where: { id: documentId, tenantId },
      select: { fileName: true, uploader: { select: { email: true } } },
    });
  });
  if (!row) return { ok: false, emailed: false };
  try {
    await mail({
      to: row.uploader.email,
      subject: `Your document "${row.fileName}" was not approved`,
      html: `<p>Your document <strong>${escapeHtml(row.fileName)}</strong> was reviewed and not approved for the chatbot.</p><p>Reason: ${escapeHtml(cleanReason)}</p><p>Please upload a corrected version as a new document.</p>`,
    });
    return { ok: true, emailed: true };
  } catch (err) {
    console.error("[rag] rejection email failed:", err);
    return { ok: true, emailed: false };
  }
}
