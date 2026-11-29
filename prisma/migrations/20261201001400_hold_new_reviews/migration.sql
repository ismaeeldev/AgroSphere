-- F-237: optional store setting - hold new reviews for approval (default off = publish immediately).
ALTER TABLE "Tenant" ADD COLUMN "holdNewReviews" BOOLEAN NOT NULL DEFAULT false;
