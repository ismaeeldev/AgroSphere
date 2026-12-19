// F-2703 guard (database-free): staff-only documents can never reach the customer chatbot.
//  - every retrieval query joins on d.audience = 'customer';
//  - the upload API refuses a missing/invalid choice, the library default for new documents is private;
//  - existing rows stay customer-visible (so nothing live changes), and the dashboard makes the owner choose.
// The real retrieval run is covered by tests/ai-rag/fr-f2703-document-audience-db.test.mts.
// Run: npx tsx tests/ai-rag/fr-f2703-document-audience.test.mts
import { readFileSync } from "node:fs";
import { DEFAULT_NEW_DOCUMENT_AUDIENCE, isDocumentAudience } from "../../lib/rag/audience";

let failures = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "ok" : "FAIL"} ${name}`);
  if (!ok) failures++;
}

check("customer and staff are valid audiences", isDocumentAudience("customer") && isDocumentAudience("staff"));
for (const bad of ["", "public", "Customer", null, undefined, 1, {}]) check(`invalid audience refused: ${JSON.stringify(bad)}`, !isDocumentAudience(bad));
check("a new document defaults to PRIVATE (staff) at the library level", DEFAULT_NEW_DOCUMENT_AUDIENCE === "staff");

const retrieve = readFileSync("lib/rag/retrieve.ts", "utf8");
const hybrid = readFileSync("lib/rag/hybrid.ts", "utf8");
check("vector retrieval filters on d.audience = 'customer'", /d\.audience = 'customer'/.test(retrieve));
check("hybrid retrieval filters BOTH candidate lists (vector and full-text)", (hybrid.match(/d\.audience = 'customer'/g) ?? []).length === 2);
// No other query reads chunks for customers: any new SELECT from DocumentChunk joined to TenantDocument must carry the filter.
for (const f of ["lib/rag/retrieve.ts", "lib/rag/hybrid.ts"]) {
  const src = readFileSync(f, "utf8");
  const joins = (src.match(/JOIN "TenantDocument"/g) ?? []).length;
  const filters = (src.match(/d\.audience = 'customer'/g) ?? []).length;
  check(`${f}: every TenantDocument join has the audience filter (${filters}/${joins})`, filters >= joins);
}

const route = readFileSync("app/api/dashboard/ai/documents/route.ts", "utf8");
check("upload API requires an explicit audience (400 audience_required)", /audience_required/.test(route) && /isDocumentAudience\(audience\)/.test(route));
const idRoute = readFileSync("app/api/dashboard/ai/documents/[id]/route.ts", "utf8");
check("PATCH changes audience for the tenant's own document only and audits it", /tenantId: guard\.tenantId/.test(idRoute) && /AI_DOCUMENT_AUDIENCE_CHANGED/.test(idRoute));

const migration = readFileSync("prisma/migrations/20261130100000_tenant_document_audience/migration.sql", "utf8");
check("migration keeps existing documents customer-visible", /DEFAULT 'customer'/.test(migration));
check("migration constrains the column to the two valid values", /CHECK \("audience" IN \('customer', 'staff'\)\)/.test(migration));

const ui = readFileSync("components/dashboard/ai/DocumentsClient.tsx", "utf8");
check("upload UI makes the owner choose first", /Who is this document for\? \(required\)/.test(ui) && /audience === null/.test(ui));
check("upload form sends the audience", /form\.append\("audience", audience\)/.test(ui));
check("each row lets the owner change the audience", /AudienceCell/.test(ui) && /method: "PATCH"/.test(ui));
check("startUpload depends on the chosen audience (no stale value)", /\[uploading, audience, quota, load, loadQuota\]/.test(ui));

if (failures) { console.log(`${failures} failed`); process.exit(1); }
console.log("all passed");
