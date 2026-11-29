-- F-1000/F-1730/F-1732: snapshot lot expiry and registration number on order lines. Additive.
ALTER TABLE "OrderItem" ADD COLUMN "lotExpiryDate" DATE;
ALTER TABLE "OrderItem" ADD COLUMN "registrationNumber" TEXT;
