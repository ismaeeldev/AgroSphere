// Module 12.1 - public-address classification for the SSRF guard. Pure and allow-list shaped: an address
// is usable only if it is a globally routable unicast address; everything private, loopback,
// link-local (incl. the 169.254.169.254 cloud-metadata endpoint), shared/CGNAT, documentation,
// multicast, reserved or otherwise special-purpose is refused. IPv4-embedding IPv6 forms
// (IPv4-mapped ::ffff:a.b.c.d, NAT64 64:ff9b::/96, 6to4 2002::/16) are judged by the embedded IPv4.

export function parseIPv4(s: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  // Leading zeros are octal in some resolvers ("010.0.0.1" = 8.0.0.1) - ambiguous input is refused outright.
  if (m.slice(1).some((p) => p.length > 1 && p.startsWith("0"))) return null;
  return parts;
}

function isPublicIPv4Octets([a, b, c]: number[]): boolean {
  if (a === 0) return false; // 0.0.0.0/8 "this network"
  if (a === 10) return false; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return false; // 100.64/10 CGNAT
  if (a === 127) return false; // loopback
  if (a === 169 && b === 254) return false; // link-local + cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return false; // RFC1918
  if (a === 192 && b === 0 && c === 0) return false; // 192.0.0.0/24 IETF
  if (a === 192 && b === 0 && c === 2) return false; // TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return false; // 6to4 relay
  if (a === 192 && b === 168) return false; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmarking
  if (a === 198 && b === 51 && c === 100) return false; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return false; // TEST-NET-3
  if (a >= 224) return false; // multicast, reserved, broadcast
  return true;
}

/** Expands an IPv6 literal to 8 16-bit groups, or null when it is not a valid IPv6 address. */
export function parseIPv6(input: string): number[] | null {
  let s = input.trim();
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  if (s.includes("%")) return null; // zone ids are never a public destination
  if (!/^[0-9a-fA-F:.]+$/.test(s) || !s.includes(":")) return null;
  let tail: number[] = [];
  const lastColon = s.lastIndexOf(":");
  if (s.slice(lastColon + 1).includes(".")) {
    const v4 = parseIPv4(s.slice(lastColon + 1));
    if (!v4) return null;
    tail = [(v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]];
    s = s.slice(0, lastColon + 1) + "0:0";
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const toGroups = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    for (const g of part.split(":")) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = toGroups(halves[0]);
  if (!head) return null;
  let groups: number[];
  if (halves.length === 2) {
    const rest = toGroups(halves[1]);
    if (!rest) return null;
    const missing = 8 - head.length - rest.length;
    if (missing < 1) return null;
    groups = [...head, ...new Array<number>(missing).fill(0), ...rest];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  if (tail.length) {
    groups[6] = tail[0];
    groups[7] = tail[1];
  }
  return groups;
}

const v4From = (hi: number, lo: number): number[] => [hi >> 8, hi & 255, lo >> 8, lo & 255];

function isPublicIPv6(g: number[]): boolean {
  const zero = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);
  // ::/96 covers :: , ::1 and the deprecated IPv4-compatible form.
  if (zero(0, 6)) return false;
  // IPv4-mapped ::ffff:a.b.c.d
  if (zero(0, 5) && g[5] === 0xffff) return isPublicIPv4Octets(v4From(g[6], g[7]));
  // NAT64 64:ff9b::/96 (embedded IPv4); the local-use 64:ff9b:1::/48 is refused.
  if (g[0] === 0x64 && g[1] === 0xff9b) return g[2] === 0 && zero(2, 6) && isPublicIPv4Octets(v4From(g[6], g[7]));
  // 6to4 2002::/16 carries an IPv4 in groups 1-2.
  if (g[0] === 0x2002) return isPublicIPv4Octets(v4From(g[1], g[2]));
  // Only global unicast 2000::/3 may remain (this drops fc00::/7, fe80::/10, ff00::/8, fec0::/10, 100::/64 ...).
  if ((g[0] & 0xe000) !== 0x2000) return false;
  if (g[0] === 0x2001 && g[1] < 0x200) return false; // 2001::/23 IETF protocol assignments (Teredo, ORCHID, benchmarking)
  if (g[0] === 0x2001 && g[1] === 0xdb8) return false; // documentation
  if (g[0] === 0x3fff && g[1] <= 0x0fff) return false; // 3fff::/20 documentation
  return true;
}

/** True only for a globally routable address. Anything unparseable is NOT public. */
export function isPublicIp(address: string): boolean {
  const v4 = parseIPv4(address);
  if (v4) return isPublicIPv4Octets(v4);
  const v6 = parseIPv6(address);
  if (v6) return isPublicIPv6(v6);
  return false;
}

export function ipFamily(address: string): 4 | 6 | null {
  if (parseIPv4(address)) return 4;
  if (parseIPv6(address)) return 6;
  return null;
}
