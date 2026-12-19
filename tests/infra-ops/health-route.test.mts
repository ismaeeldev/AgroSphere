// Offline test for GET/HEAD /api/health (no DB, no vendor). Run: npx tsx tests/infra-ops/health-route.test.mts
import * as route from "@/app/api/health/route";

let failed = 0;
const ok = (n: string, c: boolean) => { if (!c) failed++; console.log(`${c ? "PASS" : "FAIL"}  ${n}`); };
const g = await (route.GET as () => Promise<Response>)();
const body = await g.json();
ok("GET 200", g.status === 200);
ok("GET body is exactly status ok", JSON.stringify(body) === '{"status":"ok"}');
ok("GET no-store", /no-store/.test(g.headers.get("cache-control") ?? ""));
const h = await (route.HEAD as () => Promise<Response>)();
ok("HEAD 200", h.status === 200);
ok("HEAD no-store", /no-store/.test(h.headers.get("cache-control") ?? ""));
ok("no secret-like content", !/sk_|whsec_|postgres/.test(JSON.stringify(body)));
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
