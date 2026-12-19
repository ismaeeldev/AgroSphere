// Module 17.6: client-side block keys `<type>-<8+ base36>` (the shape the server's blockKeyOk accepts). A tiny generator with injectable entropy
// so the collision-retry path is testable: the caller passes the set of keys already in use and gets back one that is not.
const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
export const KEY_SUFFIX_MIN = 8;
export const KEY_MAX = 64;

/** Uniform random integers in [0, n). Default: Web Crypto with rejection sampling (no modulo bias). */
export type RandomInt = (n: number) => number;

export const cryptoRandomInt: RandomInt = (n) => {
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  for (;;) {
    globalThis.crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % n;
  }
};

export function randomSuffix(len: number, rand: RandomInt = cryptoRandomInt): string {
  let s = "";
  for (let i = 0; i < len; i++) s += ALPHABET[rand(ALPHABET.length)];
  return s;
}

/** True when `key` is `<type>-<8+ lowercase letters/digits>` and within the 64 character limit. */
export function isBlockKeyOf(key: string, type: string): boolean {
  return key.length <= KEY_MAX && key.startsWith(`${type}-`) && /^[a-z0-9]{8,}$/.test(key.slice(type.length + 1));
}

/**
 * A fresh key for `type` that is not in `taken`. After a collision it retries; after 4 collisions in a row it lengthens the suffix, so it always
 * terminates (the suffix is capped by the 64 character limit; at that cap a deterministic counter suffix is used as the last resort).
 */
export function generateBlockKey(type: string, taken: ReadonlySet<string> | ((k: string) => boolean), rand: RandomInt = cryptoRandomInt): string {
  const isTaken = typeof taken === "function" ? taken : (k: string) => taken.has(k);
  const maxLen = Math.max(KEY_SUFFIX_MIN, KEY_MAX - type.length - 1);
  let len = KEY_SUFFIX_MIN;
  for (let attempt = 0; attempt < 64; attempt++) {
    const key = `${type}-${randomSuffix(len, rand)}`;
    if (!isTaken(key)) return key;
    if (attempt % 4 === 3 && len < maxLen) len++;
  }
  for (let i = 0; ; i++) {
    const key = `${type}-${i.toString(36).padStart(KEY_SUFFIX_MIN, "0")}`;
    if (!isTaken(key)) return key;
  }
}
