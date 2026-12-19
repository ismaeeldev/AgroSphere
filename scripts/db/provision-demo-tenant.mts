// Module 15.4 - provision / reset the permanent demo tenant. Idempotent: safe to re-run (it IS the daily reset).
//   npx tsx --env-file=.env.local scripts/db/provision-demo-tenant.mts [--subdomain demo] [--real-embeddings] [--dry-run] [--confirm-production]
// --dry-run            read-only: reports whether a real run would create, reset or refuse; writes nothing, calls no vendor.
// --confirm-production REQUIRED when the environment carries a LIVE Stripe key (sk_live_) i.e. a production target: a reset wipes
//                      and re-seeds the demo tenant's content, so it must be an explicit decision, never an accident.
// Default embeddings are deterministic fakes (no vendor call). --real-embeddings uses the platform OpenAI embedder once
// for ~8 short chunks (a fraction of a cent); run it ONCE against production after OPENAI_API_KEY is set so demo chat has real RAG.
import { planDemoProvision, provisionDemoTenant } from "@/lib/demo/provision";

const args = process.argv.slice(2);
const sub = args.includes("--subdomain") ? args[args.indexOf("--subdomain") + 1] : undefined;
const live = (process.env.STRIPE_SECRET_KEY ?? "").startsWith("sk_live_");
if (process.env.NEXT_PUBLIC_IS_STAGING === "true" && live) { console.error("Refusing: staging environment with a LIVE Stripe key."); process.exit(1); }

if (args.includes("--dry-run")) {
  const plan = await planDemoProvision(sub);
  console.log(JSON.stringify({ dryRun: true, ...plan, productionTarget: live }, null, 1));
  process.exit(plan.action === "refuse" ? 1 : 0);
}
if (live && !args.includes("--confirm-production")) {
  console.error("Refusing: a LIVE Stripe key means this is the production environment. Run with --dry-run first, then re-run with --confirm-production.");
  process.exit(1);
}
let embed;
if (args.includes("--real-embeddings")) {
  const { openAiEmbedder } = await import("@/lib/rag/embeddings");
  embed = (t: string[]) => openAiEmbedder.embed(t);
}
const r = await provisionDemoTenant({ subdomain: sub, embed, trigger: "cli" });
console.log(JSON.stringify({ tenantId: r.tenantId, created: r.created, counts: r.counts }, null, 1));
process.exit(0);
