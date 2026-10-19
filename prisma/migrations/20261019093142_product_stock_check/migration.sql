-- CHECK (stock >= 0) database-level backstop, per SRS 3.3.1a.
--
-- Why raw SQL: Prisma 7.10's schema DSL has no CHECK-constraint support (no @db.Check or
-- equivalent), so this constraint is expressed directly against the database rather than only
-- existing as a comment/convention that a raw SQL client could silently bypass. This is a true
-- database-level backstop against negative stock, independent of the application-layer atomic
-- compare-and-decrement UPDATE (SRS 3.3.1a) that Module 8 will build on top of this.
ALTER TABLE "Product" ADD CONSTRAINT "Product_stock_non_negative" CHECK ("stock" >= 0);
