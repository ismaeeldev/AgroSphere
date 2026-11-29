// F-433: coarse, privacy-friendly device details for the "Signed-in devices" list. The raw User-Agent is never stored; only "Browser on OS".
export function deviceLabelFromUserAgent(ua: string | null | undefined): string {
  const s = (ua ?? "").slice(0, 400);
  if (!s) return "Unknown device";
  const browser = /Edg\//.test(s) ? "Edge" : /OPR\/|Opera/.test(s) ? "Opera" : /Firefox\//.test(s) ? "Firefox" : /Chrome\/|CriOS\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : "Browser";
  const os = /Windows/.test(s) ? "Windows" : /Android/.test(s) ? "Android" : /iPhone|iPad|iOS/.test(s) ? "iOS" : /Mac OS X|Macintosh/.test(s) ? "macOS" : /Linux/.test(s) ? "Linux" : "unknown OS";
  return `${browser} on ${os}`;
}

/** IPv4: last octet zeroed (203.0.113.0); IPv6: first 3 groups kept; anything else (unknown, untrusted-direct) is returned as null. */
export function maskIp(ip: string | null | undefined): string | null {
  const v = (ip ?? "").trim();
  const m4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(v);
  if (m4) return `${m4[1]}.${m4[2]}.${m4[3]}.0`;
  if (/^[0-9a-f:]+$/i.test(v) && v.includes(":")) return `${v.split(":").slice(0, 3).join(":")}::`;
  return null;
}

/** Reads the current request's headers (works inside a route handler / server action; returns blanks elsewhere, e.g. in tests). */
export async function currentDeviceInfo(): Promise<{ deviceLabel: string | null; ipMasked: string | null }> {
  try {
    const { headers } = await import("next/headers");
    const { clientIp } = await import("@/lib/rate-limit/ip");
    const h = await headers();
    return { deviceLabel: deviceLabelFromUserAgent(h.get("user-agent")), ipMasked: maskIp(clientIp(h)) };
  } catch {
    return { deviceLabel: null, ipMasked: null };
  }
}
