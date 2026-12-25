// 17.12: safe reader for the stored `lists` of a block body (arrays of string records). Pure; malformed data -> []. Strings clipped, keys limited.
export function readList(body: string | null, key: string, maxItems: number, maxLen = 1200): Record<string, string>[] {
  if (!body) return [];
  try {
    const o: unknown = JSON.parse(body);
    if (typeof o !== "object" || o === null || Array.isArray(o)) return [];
    const arr = (o as Record<string, unknown>)[key];
    if (!Array.isArray(arr)) return [];
    const out: Record<string, string>[] = [];
    for (const it of arr.slice(0, maxItems)) {
      if (typeof it !== "object" || it === null || Array.isArray(it)) continue;
      const rec: Record<string, string> = {};
      for (const [k, v] of Object.entries(it)) if (typeof v === "string" && k.length <= 40) rec[k] = v.slice(0, maxLen);
      out.push(rec);
    }
    return out;
  } catch {
    return [];
  }
}
