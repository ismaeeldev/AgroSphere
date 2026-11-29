import { DB_TRACE_ENABLED, recordRoundTrip } from "./trace";

// Round-trip reduction for the Neon WebSocket pool, applied to the pool that backs the Prisma adapter (lib/prisma.ts).
// Every statement on the remote Neon database costs one network round trip (~290 ms from here), so the fixed overhead of
// withTenantContext/withPlatformContext (BEGIN, set_config, <work>, COMMIT = 4 round trips for a single read) dominated page latency.
//
// Two transformations, both invisible to Prisma and to every caller, and neither weakens tenant isolation:
//
//  1. BEGIN + SET-CONTEXT merge. Prisma's startTransaction sends `BEGIN`; the wrapper holds it back and, when the very next statement is the
//     tenant/platform context set_config (the exact text auth-db.ts emits), sends `BEGIN; SELECT set_config(<ctx>, <literal>, true)` as ONE
//     simple-protocol query. The setting is still transaction-local (is_local = true), so it is discarded at COMMIT/ROLLBACK and can never
//     leak to the next user of a pooled connection. The tenant id is interpolated ONLY after it matches a strict id charset
//     (/^[A-Za-z0-9_-]{1,64}$/); anything else falls back to the original two-statement path with a bind parameter.
//     Any other first statement flushes a plain `BEGIN` first, so non-context transactions behave exactly as before.
//
//  2. Deferred COMMIT for pure reads. When every statement in the transaction was a plain SELECT (no FOR UPDATE/SHARE, no advisory
//     locks, no sequence/side-effect functions) the COMMIT is sent but not awaited: the caller already holds its rows, there is nothing
//     to make durable, and the connection is NOT returned to the pool until the COMMIT has settled (release is deferred; a COMMIT error
//     destroys the connection). Any write, lock, or failure keeps the original synchronous COMMIT/ROLLBACK.

const TENANT_SET_SQL = "SELECT set_config('app.tenant_id', $1, true)";
const PLATFORM_SET_SQL = "SELECT set_config('app.is_platform_context', 'true', true)";
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const NOT_PURE = /\bFOR\s+(NO\s+KEY\s+)?(UPDATE|SHARE)\b|\bFOR\s+KEY\s+SHARE\b|pg_advisory|nextval|setval|set_config|pg_notify|\blo_\w+\(|\bcreate_\w+\(|\bINTO\b/i;

interface Tx {
  inTx: boolean; // a transaction is open (real BEGIN sent) or logically open (BEGIN deferred)
  pendingBegin: boolean; // BEGIN not yet sent to the server
  pure: boolean; // every statement so far was a plain SELECT
  commit: Promise<unknown> | null; // in-flight deferred COMMIT
}

type QueryFn = (this: unknown, config: unknown, values?: unknown, cb?: unknown) => Promise<unknown> | unknown;
interface PgClient {
  query: QueryFn;
  release: (err?: unknown) => void;
}
interface PgPool {
  connect: (cb?: unknown) => unknown;
}

// Hooks are ON by default since every parity suite (guard-require-session-db, tenant-rls-coverage, dashboard-api-handlers-db, withtenantcontext-isolation-db, lists, flow162, cross-module) passed with them on. DB_ROUNDTRIP_OPT=0 turns them off (kill switch / baseline). Tracing works either way.
const OPTIMIZE = process.env.DB_ROUNDTRIP_OPT !== "0";
const states = new WeakMap<object, Tx>();
const wrapped = new WeakSet<object>();
const fakeResult = (command: string) => ({ command, rowCount: null, oid: null, rows: [], fields: [] });

function textOf(config: unknown): string | null {
  if (typeof config === "string") return config;
  if (config && typeof config === "object" && typeof (config as { text?: unknown }).text === "string") return (config as { text: string }).text;
  return null;
}

function wrapClient(client: PgClient): void {
  states.set(client, { inTx: false, pendingBegin: false, pure: true, commit: null }); // fresh state for every checkout
  if (wrapped.has(client)) return;
  wrapped.add(client);
  const origQuery = client.query;

  const timed = async (self: unknown, text: string, config: unknown, values: unknown): Promise<unknown> => {
    if (!DB_TRACE_ENABLED) return values === undefined ? origQuery.call(self, config) : origQuery.call(self, config, values);
    const t0 = Date.now();
    try {
      return await (values === undefined ? origQuery.call(self, config) : origQuery.call(self, config, values));
    } finally {
      recordRoundTrip("query", text, t0);
    }
  };

  client.query = function patched(this: unknown, config: unknown, values?: unknown, cb?: unknown) {
    const text = textOf(config);
    const st = states.get(client)!;
    // Callback / Query-object / unknown forms: pass straight through (the Prisma adapter only uses the promise form).
    if (text === null || typeof values === "function" || cb !== undefined) {
      if (!DB_TRACE_ENABLED) return origQuery.call(this, config, values, cb);
      // pg-pool's own pool.query() (every non-transactional Prisma statement) uses the callback form: count it.
      const t0 = Date.now();
      const done = (fn: unknown) => (...a: unknown[]) => {
        recordRoundTrip("query", text ?? "(query object)", t0);
        return (fn as (...x: unknown[]) => unknown)(...a);
      };
      if (typeof values === "function") return origQuery.call(this, config, done(values));
      return origQuery.call(this, config, values, typeof cb === "function" ? done(cb) : cb);
    }
    const args = Array.isArray(values) ? (values as unknown[]) : undefined;
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the async body below needs the pg client as `this`
    const self = this;

    if (!OPTIMIZE) return timed(self, text, config, values);
    return (async () => {
      if (text === "BEGIN" && !st.inTx) {
        st.inTx = true;
        st.pendingBegin = true;
        st.pure = true;
        return fakeResult("BEGIN");
      }
      if (st.pendingBegin) {
        // First statement after the held-back BEGIN.
        if (text === TENANT_SET_SQL && args?.length === 1 && typeof args[0] === "string" && SAFE_ID.test(args[0])) {
          st.pendingBegin = false;
          const res = (await timed(self, "BEGIN; set_config(app.tenant_id)", `BEGIN; SELECT set_config('app.tenant_id', '${args[0]}', true)`, undefined)) as unknown[];
          return Array.isArray(res) ? res[1] : res;
        }
        if (text === PLATFORM_SET_SQL && (!args || args.length === 0)) {
          st.pendingBegin = false;
          const res = (await timed(self, "BEGIN; set_config(app.is_platform_context)", `BEGIN; ${PLATFORM_SET_SQL}`, undefined)) as unknown[];
          return Array.isArray(res) ? res[1] : res;
        }
        if (text === "ROLLBACK" || text === "COMMIT") {
          // Nothing was ever sent, so there is nothing to finish.
          st.inTx = false;
          st.pendingBegin = false;
          return fakeResult(text);
        }
        st.pendingBegin = false;
        await timed(self, "BEGIN", "BEGIN", undefined);
      }
      if (text === "COMMIT" && st.inTx) {
        st.inTx = false;
        if (st.pure) {
          // Pure read: send COMMIT without waiting. release() (below) holds the connection until it settles; an error destroys it.
          const p = Promise.resolve(timed(self, "COMMIT(deferred)", "COMMIT", undefined));
          st.commit = p.then(
            () => undefined,
            (e: unknown) => {
              throw e ?? new Error("deferred COMMIT failed");
            },
          );
          st.commit.catch(() => undefined); // handled in release()
          return fakeResult("COMMIT");
        }
      }
      if (text === "ROLLBACK" || text === "COMMIT") st.inTx = false;
      else if (st.inTx && (!/^\s*SELECT\b/i.test(text) || NOT_PURE.test(text))) st.pure = false;
      return timed(self, text, config, values);
    })();
  } as QueryFn;

  const patchRelease = (c: PgClient) => {
    const rel = c.release;
    c.release = (err?: unknown) => {
      const st = states.get(c);
      if (st?.commit) {
        const p = st.commit;
        st.commit = null;
        p.then(
          () => rel.call(c, err),
          (e) => rel.call(c, e ?? true),
        );
        return;
      }
      // A client handed back with a real transaction still open must not be reused: destroy it rather than let the next user inherit it.
      if (st && st.inTx && !st.pendingBegin) {
        st.inTx = false;
        rel.call(c, err ?? new Error("connection released inside an open transaction"));
        return;
      }
      rel.call(c, err);
    };
  };
  // pg-pool re-assigns client.release on every checkout, so the release wrapper is installed per checkout (see prep()).
  (client as unknown as { __patchRelease: () => void }).__patchRelease = () => patchRelease(client);
}

function prep(client: PgClient): void {
  wrapClient(client);
  (client as unknown as { __patchRelease: () => void }).__patchRelease();
}

/** Install the hooks on a pool created by the Prisma Neon adapter. Idempotent per pool. */
export function hookPool(pool: PgPool): void {
  const p = pool as PgPool & { __hooked?: boolean };
  if (p.__hooked || (!OPTIMIZE && !DB_TRACE_ENABLED)) return;
  p.__hooked = true;
  const origConnect = pool.connect.bind(pool) as (cb?: unknown) => unknown;
  pool.connect = function connect(cb?: unknown) {
    const t0 = DB_TRACE_ENABLED ? Date.now() : 0;
    if (typeof cb === "function") {
      return origConnect((err: unknown, client: PgClient | undefined, done: unknown) => {
        if (client) prep(client);
        (cb as (...a: unknown[]) => void)(err, client, done);
      });
    }
    return (origConnect() as Promise<PgClient>).then((client) => {
      prep(client);
      if (DB_TRACE_ENABLED) recordRoundTrip("connect", "pool.connect", t0);
      return client;
    });
  };
}
