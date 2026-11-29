// A Neon/pg pool re-emits WebSocket failures on idle connections as an 'error' event. With no listener, Node treats that as an
// uncaught exception and the whole server process exits (seen as `⨯ Error: [object ErrorEvent]`). The pool already discards the dead
// connection and opens a new one on the next query, so logging is the correct handling. No imports: also used from the Edge-adjacent proxy path.
interface ErrorEmitter {
  on?: (event: "error", cb: (err: unknown) => void) => unknown;
}

const guarded = new WeakSet<object>();

export function guardPoolErrors(pool: unknown): void {
  if (!pool || typeof pool !== "object" || guarded.has(pool)) return;
  const emitter = pool as ErrorEmitter;
  if (typeof emitter.on !== "function") return;
  guarded.add(pool);
  emitter.on("error", (err) => {
    const message = err instanceof Error ? err.message : typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : String(err);
    console.warn(JSON.stringify({ level: "warn", event: "db_pool_idle_error", message: message.slice(0, 200) }));
  });
}

/** Wraps an adapter factory's connect() so every pool it creates gets the error guard. */
export function guardAdapterPools<T extends { connect: () => Promise<{ underlyingDriver: () => unknown }> }>(factory: T): T {
  const orig = factory.connect.bind(factory);
  factory.connect = (async () => {
    const a = await orig();
    guardPoolErrors(a.underlyingDriver());
    return a;
  }) as T["connect"];
  return factory;
}
