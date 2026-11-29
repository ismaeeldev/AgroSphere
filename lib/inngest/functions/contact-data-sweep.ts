import { inngest } from "@/lib/inngest/client";
import { anonymizeOldPreSalesTickets, anonymizeOldRejectedApplications, purgeOldEmailLog, sweepContactData } from "@/lib/retention/contact-data";

// F-220 - daily purge of unconfirmed newsletter sign-ups (30 days) and resolved contact messages (24 months).
export const contactDataSweep = inngest.createFunction(
  { id: "contact-data-sweep", name: "Contact data - retention purge", triggers: [{ cron: "TZ=UTC 40 4 * * *" }], concurrency: { limit: 1 } },
  async ({ step }) => {
    const contact = await step.run("sweep", () => sweepContactData());
    const preSalesAnonymized = await step.run("pre-sales", () => anonymizeOldPreSalesTickets());
    const rejectedAnonymized = await step.run("rejected-applications", () => anonymizeOldRejectedApplications());
    const emailLogPurged = await step.run("email-log", () => purgeOldEmailLog());
    return { ...contact, preSalesAnonymized, rejectedAnonymized, emailLogPurged };
  }
);
