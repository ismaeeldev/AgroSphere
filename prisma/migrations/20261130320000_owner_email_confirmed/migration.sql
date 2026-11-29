-- F-104: the applicant proves they own the owner email before approval. Existing non-pending tenants are treated as confirmed (they already received and used an invite).
ALTER TABLE "Tenant" ADD COLUMN "ownerEmailConfirmedAt" TIMESTAMP(3);
UPDATE "Tenant" SET "ownerEmailConfirmedAt" = "createdAt" WHERE status::text <> 'pending';
