// Tenant timezone helpers (Tenant.timezone, IANA name, default "UTC"). Pure + dependency-free so the
// finance windows, dashboard widgets and order filters all agree on what "a local day" means.

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function fmt(tz: string): Intl.DateTimeFormat {
  let f = formatterCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
    });
    formatterCache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return false;
  // Audit C-006: Intl accepts fixed-offset zones ("+05:00", "-08:00", "+05") but Postgres AT TIME ZONE reads them POSIX-style (sign inverted) or
  // rejects them, so finance/analytics buckets would be 10h off or 500. Only IANA names are valid.
  if (/^[+\-\d]/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Offset (ms) of `tz` from UTC at the given instant: local wall clock - UTC wall clock. */
function offsetMs(at: Date, tz: string): number {
  const p: Record<string, number> = {};
  for (const part of fmt(tz).formatToParts(at)) if (part.type !== "literal") p[part.type] = Number(part.value);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Local calendar date (year, 1-based month, day) of an instant in `tz`. */
export function localYmd(at: Date, tz: string): { y: number; m: number; d: number } {
  if (tz === "UTC") return { y: at.getUTCFullYear(), m: at.getUTCMonth() + 1, d: at.getUTCDate() };
  const shifted = new Date(at.getTime() + offsetMs(at, tz));
  return { y: shifted.getUTCFullYear(), m: shifted.getUTCMonth() + 1, d: shifted.getUTCDate() };
}

/** The UTC instant of local midnight at the start of y-m-d in `tz` (month 1-based; day/month overflow normalises). */
export function zonedMidnightUtc(y: number, m: number, d: number, tz: string): Date {
  const naive = Date.UTC(y, m - 1, d);
  if (tz === "UTC") return new Date(naive);
  // Two-pass fix handles DST transitions between the guess and the real instant.
  let t = naive - offsetMs(new Date(naive), tz);
  t = naive - offsetMs(new Date(t), tz);
  return new Date(t);
}

/** YYYY-MM-DD of an instant in `tz`. */
export function localDateKey(at: Date, tz: string): string {
  const { y, m, d } = localYmd(at, tz);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function normalizeTimeZone(tz: string | null | undefined): string {
  return tz && isValidTimeZone(tz) ? tz : "UTC";
}

/** Local hour of day (0-23) of an instant in `tz`. */
export function localHour(at: Date, tz: string): number {
  if (tz === "UTC") return at.getUTCHours();
  return new Date(at.getTime() + offsetMs(at, tz)).getUTCHours();
}
