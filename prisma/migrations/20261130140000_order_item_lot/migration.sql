-- F-1377/F-1300: lot number of the stock sold, snapshotted on the order line (restricted-use sales register, recall tracing). Additive.
ALTER TABLE "OrderItem" ADD COLUMN "lotNumber" TEXT;
