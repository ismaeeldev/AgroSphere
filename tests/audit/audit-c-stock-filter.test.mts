// Audit C-001: the Products list stock filter and the CSV export of that filtered view must select the SAME rows.
// Run: npx tsx tests/audit/audit-c-stock-filter.test.mts
import assert from "node:assert/strict";
import { isLowStock, matchesStockFilter, type StockFilter } from "../../lib/low-stock";

const D = 5;
const rows = [
  { id: "out-active", stock: 0, lowStockThreshold: null, isActive: true, archivedAt: null },
  { id: "low-active", stock: 3, lowStockThreshold: null, isActive: true, archivedAt: null },
  { id: "low-own-threshold", stock: 9, lowStockThreshold: 10, isActive: true, archivedAt: null },
  { id: "low-inactive", stock: 2, lowStockThreshold: null, isActive: false, archivedAt: null },
  { id: "low-archived", stock: 2, lowStockThreshold: null, isActive: false, archivedAt: new Date() },
  { id: "ok", stock: 50, lowStockThreshold: null, isActive: true, archivedAt: null },
  { id: "out-archived", stock: 0, lowStockThreshold: null, isActive: false, archivedAt: new Date() },
];
const ids = (f: StockFilter) => rows.filter((r) => matchesStockFilter(r, f, D)).map((r) => r.id);

// The list's rule (route.ts before the fix): low_stock = live AND stock <= threshold (INCLUDES stock 0).
assert.deepEqual(ids("low_stock"), ["out-active", "low-active", "low-own-threshold"]);
assert.deepEqual(ids("out_of_stock"), ["out-active", "out-archived"]);
assert.deepEqual(ids("in_stock"), ["ok"]);
// The OLD export rule (stock > 0 && isLowStock, any status) is what diverged: it dropped out-active and leaked archived/inactive rows.
const oldExportLow = rows.filter((r) => r.stock > 0 && isLowStock(r.stock, r.lowStockThreshold, D)).map((r) => r.id);
assert.notDeepEqual(oldExportLow, ids("low_stock"), "documents the pre-fix divergence");
console.log("ok - audit-c stock filter shared predicate");
