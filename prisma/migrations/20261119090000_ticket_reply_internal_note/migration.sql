-- Super Admin audit C: internal staff notes on support tickets. Additive, default false; tenant queries filter isInternal = false.
ALTER TABLE "TicketReply" ADD COLUMN "isInternal" BOOLEAN NOT NULL DEFAULT false;
