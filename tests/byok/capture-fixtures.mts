// One-off capture of REAL provider responses for the differential cost check (cents): one chat call (gpt-4o-mini, 5 output tokens)
// and one embedding call, made with the platform OpenAI key from .env.local. Only the model name, the provider-reported usage and the
// capture time are stored: no key, no response id, no content. Run: npx tsx --env-file=.env.local tests/byok/capture-fixtures.mts
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import OpenAI from "openai";

const key = process.env.OPENAI_API_KEY;
if (!key) throw new Error("OPENAI_API_KEY missing");
const dir = path.resolve(import.meta.dirname, "fixtures");
mkdirSync(dir, { recursive: true });
const c = new OpenAI({ apiKey: key, maxRetries: 0, timeout: 30_000 });
const at = new Date().toISOString();

const chat = await c.chat.completions.create({ model: "gpt-4o-mini", max_tokens: 5, messages: [{ role: "user", content: "Reply with the single word: ok" }] });
writeFileSync(path.join(dir, "real-chat.json"), JSON.stringify({ provider: "openai", model: "gpt-4o-mini", capturedAt: at, usage: chat.usage }, null, 2));
const emb = await c.embeddings.create({ model: "text-embedding-3-small", input: "tomato late blight treatment schedule for smallholder farms" });
writeFileSync(path.join(dir, "real-embedding.json"), JSON.stringify({ provider: "openai", model: "text-embedding-3-small", capturedAt: at, usage: emb.usage }, null, 2));
console.log("captured", JSON.stringify({ chat: chat.usage, embedding: emb.usage }));
process.exit(0);
