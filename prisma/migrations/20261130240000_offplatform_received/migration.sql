-- F-1334: amount actually received for an off-platform (phone/counter) order; NULL for Stripe orders. total - this = balance due. Additive.
ALTER TABLE "Order" ADD COLUMN "offPlatformReceived" DECIMAL(10,2);
ALTER TABLE "Order" ADD CONSTRAINT "Order_offPlatformReceived_range" CHECK ("offPlatformReceived" IS NULL OR ("offPlatformReceived" >= 0 AND "offPlatformReceived" <= total));
