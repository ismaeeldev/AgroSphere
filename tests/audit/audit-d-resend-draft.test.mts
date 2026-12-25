// D-003 (closing pass F: real handler invocation instead of source-text assertions).
// The REAL POST handler runs with `after()` made synchronous (collected and awaited); Resend is captured (nothing leaves the machine).
// Asserts: case-insensitive + trimmed match, token rotation (hash stored, raw token only in the mail), identical response for known/unknown email,
// no mail for an unknown email, per-email limiter is case-insensitive. Throwaway draft rows are deleted at the end.
// Run: npx tsx --env-file=.env.local tests/audit/audit-d-resend-draft.test.mts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import Module from "node:module";
import { NextRequest } from "next/server";

const pending: Promise<unknown>[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const M = Module as any;
const origLoad = M._load;
M._load = function (request: string, parent: unknown, isMain: boolean) {
  const mod = origLoad.call(this, request, parent, isMain);
  if (request === "next/server") return { ...mod, after: (fn: () => unknown) => { pending.push(Promise.resolve().then(fn)); } };
  return mod;
};
void createRequire;

const { prisma } = await import("../../lib/prisma");
const { resend } = await import("../../lib/resend");
const { hashDraftToken } = await import("../../lib/draft-token");
const route = await import("../../app/api/get-started/resend-draft-link/route");

const sent: { to: unknown; html: string; subject: string }[] = [];
(resend.emails as unknown as { send: unknown }).send = async (p: { to: unknown; html: string; subject: string }) => { sent.push(p); return { data: { id: "cap" }, error: null }; };

const run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const email = `Draft.Owner.${run}@closingf.example.test`;
const oldHash = hashDraftToken(`old-${run}`);
const draft = await prisma.tenantApplicationDraft.create({ data: { draftToken: oldHash, ownerEmail: email, companyName: "cf draft" }, select: { id: true } });
const root = process.env.ROOT_DOMAIN ?? "localhost:3000";
const post = async (body: unknown, ip: string) => {
  const req = new NextRequest(`http://${root}/api/get-started/resend-draft-link`, { method: "POST", headers: { "content-type": "application/json", origin: `http://${root}`, "x-forwarded-for": ip }, body: JSON.stringify(body) } as never);
  const res: Response = await (route as never as { POST: (r: NextRequest) => Promise<Response> }).POST(req);
  await Promise.all(pending.splice(0));
  return { status: res.status, json: await res.json() };
};
let failures = 0;
const check = async (n: string, f: () => Promise<void>) => { try { await f(); console.log("  ok  ", n); } catch (e) { failures++; console.log("  FAIL", n, String((e as Error).stack).split(/\r?\n/).slice(0, 6).join(" | ")); } };
try {
  let known: unknown;
  await check("lower-cased + padded email matches the stored mixed-case draft, rotates the token, mails a link with the raw token", async () => {
    const r = await post({ email: `  ${email.toLowerCase()}  ` }, `10.9.${Math.floor(Math.random() * 200)}.1`);
    known = r.json;
    assert.equal(r.status, 200);
    assert.equal(sent.length, 1);
    assert.equal(String(sent[0].to), email, "mail goes to the address as stored");
    const m = /draftToken=([0-9a-f]+)/i.exec(sent[0].html);
    assert.ok(m, "mail carries the raw token");
    const row = await prisma.tenantApplicationDraft.findUniqueOrThrow({ where: { id: draft.id }, select: { draftToken: true } });
    assert.notEqual(row.draftToken, oldHash, "token rotated");
    assert.equal(row.draftToken, hashDraftToken(m![1]), "only the HASH is stored; the mailed raw token matches it");
  });
  await check("unknown email: identical response body, no mail (non-revealing)", async () => {
    sent.length = 0;
    const r = await post({ email: `nobody.${run}@closingf.example.test` }, `10.8.${Math.floor(Math.random() * 200)}.1`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, known);
    assert.equal(sent.length, 0);
  });
  await check("missing email is 400; handler never throws on junk", async () => {
    assert.equal((await post({}, "10.7.1.1")).status, 400);
    assert.equal((await post({ email: 5 }, "10.7.1.2")).status, 400);
  });
  await check("per-email limiter is case-insensitive (4th request for the same address in different case is limited)", async () => {
    const e = `Limit.${run}@closingf.example.test`;
    const ip = () => `10.6.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
    const codes: number[] = [];
    for (const v of [e, e.toLowerCase(), e.toUpperCase(), e, e.toLowerCase()]) codes.push((await post({ email: v }, ip())).status);
    assert.ok(codes.includes(429), `expected a 429 in ${codes.join(",")}`);
  });
} finally {
  await prisma.tenantApplicationDraft.deleteMany({ where: { id: draft.id } }).catch(() => 0);
  const left = await prisma.tenantApplicationDraft.count({ where: { id: draft.id } });
  console.log("drafts left:", left, "failures:", failures);
  await prisma.$disconnect();
  process.exit(failures || left ? 1 : 0);
}
