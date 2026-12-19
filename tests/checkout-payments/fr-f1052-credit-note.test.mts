// F-1052 guard (database-free): credit note number format, issuing wiring, visibility. Real issuing is tested in fr-f1052-credit-note-db.
// Run: npx tsx tests/checkout-payments/fr-f1052-credit-note.test.mts
import { readFileSync } from "node:fs";
import { formatCreditNoteNumber } from "../../lib/orders/credit-note-number";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("format pads to six digits", formatCreditNoteNumber(1) === "CN-000001" && formatCreditNoteNumber(123456) === "CN-123456");
check("format is different from the invoice prefix", !formatCreditNoteNumber(1).startsWith("INV"));

const refund = readFileSync("lib/stripe/handlers/refund.ts", "utf8");
check("the refund webhook issues a note only when the refund total increased", /if \(after > before\) await issueCreditNote\(tx,/.test(refund));
check("issuing happens inside the locked transaction (same tx as refundedAmount)", refund.indexOf("issueCreditNote(tx") > refund.indexOf("const after = Math.max(before, newTotal)") && refund.indexOf("issueCreditNote(tx") < refund.indexOf("return { before, after, full"));

const cn = readFileSync("lib/orders/credit-note.ts", "utf8");
check("exactly-once per cumulative total: looked up first, so no number is consumed on a replay", cn.indexOf("SELECT \"number\" FROM \"CreditNote\"") < cn.indexOf("INSERT INTO \"TenantInvoiceCounter\""));
check("amount is the INCREASE, rounded to cents", /Math\.round\(\(p\.after - p\.before\) \* 100\) \/ 100/.test(cn));

const mig = readFileSync("prisma/migrations/20261130110000_credit_notes/migration.sql", "utf8");
check("migration is row-level-secured and forced", /ENABLE ROW LEVEL SECURITY/.test(mig) && /FORCE ROW LEVEL SECURITY/.test(mig) && /tenant_isolation/.test(mig));
check("migration forbids duplicate numbers and duplicate (order, cumulative)", /CreditNote_tenantId_number_key/.test(mig) && /CreditNote_orderId_cumulativeRefunded_key/.test(mig));
check("migration forbids zero/negative notes", /CHECK \("amount" > 0\)/.test(mig));

const api = readFileSync("app/api/dashboard/orders/[id]/route.ts", "utf8");
check("the order API returns the credit notes", /creditNotes: order\.creditNotes\.map/.test(api));
const ui = readFileSync("components/dashboard/orders/OrderDetailClient.tsx", "utf8");
check("the order page lists the credit notes", /aria-label="Credit notes"/.test(ui));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
