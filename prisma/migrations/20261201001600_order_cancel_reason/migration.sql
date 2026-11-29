-- F-1085: optional customer cancellation reason category.
ALTER TABLE "Order" ADD COLUMN "cancelReason" TEXT;
