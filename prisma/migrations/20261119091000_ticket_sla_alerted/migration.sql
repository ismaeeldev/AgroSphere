-- Super Admin audit C: remember that the SLA-breach alert for the current deadline was sent (reset to NULL when a reopen sets a new deadline).
ALTER TABLE "SupportTicket" ADD COLUMN "slaAlertedAt" TIMESTAMP(3);
