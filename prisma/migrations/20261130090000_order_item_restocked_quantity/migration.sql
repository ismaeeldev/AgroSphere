-- F-414: units of an order line that staff have returned to stock after a return/refund of shipped goods.
-- Additive and defaulted: existing rows read 0, nothing else changes.
ALTER TABLE "OrderItem" ADD COLUMN "restockedQuantity" INTEGER NOT NULL DEFAULT 0;
