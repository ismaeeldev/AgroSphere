-- F-1012/F-1734: dangerous-goods flag per product (hazardous agrochemicals need special carriage). Additive, default false.
ALTER TABLE "Product" ADD COLUMN "dangerousGoods" BOOLEAN NOT NULL DEFAULT false;
