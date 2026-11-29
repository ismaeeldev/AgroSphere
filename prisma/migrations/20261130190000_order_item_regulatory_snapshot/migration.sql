-- F-1317: what was sold, as of the sale: the product's regulatory class and approved label URL snapshotted on the order line. Additive.
ALTER TABLE "OrderItem" ADD COLUMN "regulatoryClass" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN "approvedLabelUrl" TEXT;
