-- Super Admin audit C: first public staff reply stops the SLA clock; cleared on reopen.
ALTER TABLE "SupportTicket" ADD COLUMN "firstResponseAt" TIMESTAMP(3);
