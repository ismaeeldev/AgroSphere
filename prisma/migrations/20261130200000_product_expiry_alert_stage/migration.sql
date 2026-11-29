-- F-1302: highest expiry alert already sent for the product's current best-before date (0 none, 1 within 30 days, 2 expired). Additive.
ALTER TABLE "Product" ADD COLUMN "expiryAlertStage" INTEGER NOT NULL DEFAULT 0;
