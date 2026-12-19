/* eslint-disable @typescript-eslint/no-explicit-any -- benchmark harness */
// 17.17 s9.8 lock-hold benchmark: publishPage of a 30-block page on a THROWAWAY tenant (purged afterwards). Reports
//   (a) statement count (round trips) of the publish, from the DEBUG_DB_TRACE pool tracer;
//   (b) the SERVER-SIDE lock hold, read from the DATABASE clock (no client timers): PageRevision.publishedAt (= transaction start, now()) vs the publish transaction's last
//       statement (PageLayoutDraft.updatedAt, clock_timestamp()); the client round-trip idle gaps between statements are then subtracted using a measured median RTT;
//   (c) the client-observed wall time and publishPage's own `lockHeldMs` (client clock, INCLUDES network RTT) for comparison.
// Run: NODE_ENV=test node --env-file=.env.local --import tsx scripts/module17/bench-publish-lock.mts [blocks=30]
process.env.NODE_ENV = "test";
process.env.DEBUG_DB_TRACE = "1"; // statement counting (lib/db/trace.ts); evaluated at module load, so set before any import
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { installSessionStub } from "../../tests/helpers/r12i.mts";

installSessionStub();
const nextCache = createRequire(import.meta.url)("next/cache") as any;
nextCache.revalidateTag = () => undefined;
nextCache.revalidatePath = () => undefined;
const H = await import("../../tests/helpers/audit-a.mts");
const { prisma } = await import("../../lib/prisma");
const { withTenantContext } = await import("../../lib/auth-db");
const svc = await import("../../lib/cms/content-service");
const { SECTION_ICON_NAMES } = await import("../../components/storefront/sections/section-icons");

const N = Number(process.argv[2] ?? 30);
const fx = await H.seedTenant("business", [10], [50]);
try {
  // 30 blocks > the 20-per-save and 6-per-type caps: use several types x several saves is overkill; seed through the service in chunks of 5 with maxPerPage-aware types.
  const types = ["rich-text", "image-text", "banner", "gallery", "feature-cards", "quotes", "video", "product-highlights", "contact-info", "divider"];
  const perType: Record<string, number> = { "rich-text": 6, "image-text": 6, banner: 4, gallery: 4, "feature-cards": 4, quotes: 3, video: 4, "product-highlights": 3, "contact-info": 2, divider: 10 };
  const plan: { key: string; type: string }[] = [];
  for (const t of types) for (let i = 0; i < perType[t] && plan.length < N; i++) plan.push({ key: `${t}-${randomBytes(6).toString("hex").slice(0, 10)}`, type: t });
  const pageKey = "about";
  const core = ["story", "mission", "values", "team", "trust", "cta"];
  // Seed with bulk inserts (page-save is ~3 statements per block and exceeds the 15 s transaction cap at 15+ blocks over this DB link; that is not what is measured here).
  await withTenantContext(fx.T, async (tx) => {
    let order = 0;
    await tx.sectionContent.createMany({ data: [
      ...core.map((k) => ({ tenantId: fx.T, pageKey, sectionKey: k, locale: "en", headline: `H ${k}`, order: order++, isVisible: true, publishedAt: null, contentVersion: 0 })),
      ...plan.map((c, i) => ({ tenantId: fx.T, pageKey, sectionKey: c.key, locale: "en", blockType: c.type, headline: `Block ${i}`, body: "Body", order: order++, isVisible: true, publishedAt: null, contentVersion: 0 })),
    ] });
    const json = { slots: { main: [...core, ...plan.map((c) => c.key)] }, hidden: [], removed: [] };
    await tx.pageLayoutDraft.upsert({ where: { tenantId_pageKey: { tenantId: fx.T, pageKey } }, create: { tenantId: fx.T, pageKey, json }, update: { json } });
  }, { timeout: 60_000 });
  const rows = await withTenantContext(fx.T, (tx) => tx.sectionContent.findMany({ where: { tenantId: fx.T, pageKey } }));
  const drafts = rows.filter((r) => !r.publishedAt);
  const lay = await withTenantContext(fx.T, (tx) => tx.pageLayoutDraft.findUnique({ where: { tenantId_pageKey: { tenantId: fx.T, pageKey } } }));
  const input = { userId: fx.owner, includeGlobal: false, expectedVersions: Object.fromEntries(drafts.map((d) => [d.sectionKey, String(d.contentVersion)])), draftLayoutVersion: svc.layoutVersionOf(lay), liveLayoutHash: svc.computeLiveLayoutHash(rows as any) };

  // (a) statements: the DEBUG_DB_TRACE pool tracer (lib/db/trace.ts) counts every round trip to the database inside the scope.
  const { withTrace } = await import("../../lib/db/trace");
  // (b) network RTT of this machine -> the remote DB: median of 15 trivial statements (server work ~0, so wall time ~ RTT).
  const ping: number[] = [];
  for (let i = 0; i < 15; i++) { const a = Date.now(); await prisma.$queryRaw`SELECT 1`; ping.push(Date.now() - a); }
  ping.sort((x, y) => x - y);
  const rtt = ping[Math.floor(ping.length / 2)];

  const probe: { start?: Date; end?: Date } = {};
  const { result: res, scope, wallMs } = await withTrace("publishPage", () => svc.publishPage(fx.T, pageKey as any, { ...input, serverClockProbe: probe } as any));
  if ((res as any).kind !== "ok") throw new Error(`publish failed: ${JSON.stringify(res)}`);
  const ok: any = res;
  // SERVER clock: clock_timestamp() read INSIDE the publish transaction right after the row locks were taken and right before the result is returned (COMMIT follows, ~1 fsync).
  // That span is the lock hold on the server up to COMMIT. It includes the idle gaps between statements (each statement waits one client<->server round trip), and the
  // start probe itself costs one extra round trip, so one median RTT is subtracted. "Excluding RTT" = additionally removing one RTT per remaining in-transaction statement.
  const serverSpanMs = probe.end!.getTime() - probe.start!.getTime();
  const inTxStatements = scope.events.length - 2 /* the two probes */ - 1; // approximate: everything after the lock statements is counted below
  void inTxStatements;
  const startIdx = scope.events.findIndex((e) => /clock_timestamp/.test(e.sql));
  const endIdx = scope.events.length - 1 - [...scope.events].reverse().findIndex((e) => /clock_timestamp/.test(e.sql));
  const statementsBetween = Math.max(0, endIdx - startIdx - 1);
  const spanMinusProbeRtt = serverSpanMs - rtt;
  const execOnly = Math.max(0, spanMinusProbeRtt - (statementsBetween + 1) * rtt);
  console.log(JSON.stringify({
    blocks: N,
    sectionsPublished: ok.changes.length,
    statementsTotalRoundTrips_incl_BEGIN_COMMIT_and_probes: scope.roundTrips,
    statementsInTransactionAfterLocks: statementsBetween,
    clientWallMs: wallMs,
    publishPageLockHeldMs_clientClockInclRtt: ok.lockHeldMs,
    rttMedianMs: rtt,
    serverLockHoldMs_dbClock_inclRttGaps: spanMinusProbeRtt,
    serverLockHoldMs_dbClock_excludingRtt_estimate: execOnly,
    note: "serverLockHoldMs_dbClock_inclRttGaps is measured on the database clock (lock acquired -> just before COMMIT, minus the probe's own RTT). The excluding-RTT value is span minus one median RTT per in-transaction statement: an estimate, never below 0.",
    perStatementMs: scope.events.map((e) => `${e.ms}ms ${e.sql.slice(0, 60)}`),
  }, null, 2));
} finally {
  await H.purgeAll(fx.T).catch(() => undefined);
  await prisma.$disconnect();
}
