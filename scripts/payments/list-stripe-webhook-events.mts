// Module 15.6 - derives the LIVE-mode webhook endpoint event lists from the handler registry (lib/stripe/webhook-router.ts).
//   npx tsx scripts/payments/list-stripe-webhook-events.mts [--json]      static, no network
import { readFileSync } from "node:fs";
import path from "node:path";

export function parseRegistry(src: string): { event: string; handler: string }[] {
  const body = src.slice(src.indexOf("export const stripeEventHandlers"));
  const block = body.slice(0, body.indexOf("};"));
  // Handler may be bare (`handleX`) or wrapped (`guarded(handleX)`); the inner name is the handler.
  const rows = [...block.matchAll(/^\s*"([a-z_.]+)":\s*(?:\w+\()?(\w+)\)?,/gm)].map((m) => ({ event: m[1], handler: m[2] }));
  // Multi-line arrow entries (e.g. a mode switch between two handlers): the registered handler is the last handleX in the entry.
  for (const m of block.matchAll(/^\s*"([a-z_.]+)":\s*\(\w+\) =>([\s\S]*?)(?=^\s*(?:"[a-z_.]+":|\/\/))/gm)) {
    const names = [...m[2].matchAll(/\b(handle\w+)/g)].map((x) => x[1]);
    if (names.length && !rows.some((r) => r.event === m[1])) rows.push({ event: m[1], handler: names[names.length - 1] });
  }
  return rows;
}

/** account.* events are Connect-account events (delivered to the "Connected accounts" endpoint); the rest are platform events. */
export function split(rows: { event: string; handler: string }[]) {
  const connect = rows.filter((r) => r.handler === "handleAccountStatusWebhook").map((r) => r.event);
  const platform = rows.filter((r) => r.handler !== "handleAccountStatusWebhook").map((r) => r.event);
  return { platform, connect };
}

if (process.argv[1]?.endsWith("list-stripe-webhook-events.mts")) {
  const rows = parseRegistry(readFileSync(path.resolve(import.meta.dirname, "..", "..", "lib/stripe/webhook-router.ts"), "utf8"));
  const s = split(rows);
  if (process.argv.includes("--json")) console.log(JSON.stringify(s, null, 1));
  else {
    console.log(`Endpoint 1 "Events on your account" -> secret STRIPE_WEBHOOK_SECRET (${s.platform.length} events)`);
    s.platform.forEach((e) => console.log(`  ${e}`));
    console.log(`Endpoint 2 "Events on Connected accounts" -> secret STRIPE_CONNECT_WEBHOOK_SECRET (${s.connect.length} events)`);
    s.connect.forEach((e) => console.log(`  ${e}`));
  }
}
