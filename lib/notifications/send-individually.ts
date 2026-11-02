import { sendEmailOrThrow } from "@/lib/resend";

/**
 * Module 8 audit (L5): staff alerts go out as one email PER recipient, so no staff address is
 * exposed to the others (a single `to` array shows every recipient to all of them). Every send is
 * attempted; the first failure (if any) is thrown after all have been tried.
 */
export async function sendIndividually(recipients: string[], subject: string, html: string): Promise<void> {
  const unique = [...new Set(recipients.map((r) => r.trim()).filter(Boolean))];
  const results = await Promise.allSettled(unique.map((to) => sendEmailOrThrow({ to, subject, html })));
  const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed) throw failed.reason;
}
