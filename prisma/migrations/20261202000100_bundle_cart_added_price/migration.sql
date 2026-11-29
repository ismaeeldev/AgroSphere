-- F-2144: the bundle price a customer saw when the bundle line was added, so the cart can notice a later change. NULL for legacy rows (no notice).
ALTER TABLE "BundleCartItem" ADD COLUMN "addedPrice" DECIMAL(10,2);
