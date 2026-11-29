/** D-004: String.prototype.slice(0, n) can cut an emoji / astral character in half, leaving a lone surrogate (renders as U+FFFD in meta tags, JSON-LD and emails). */
export function safeSlice(value: string, max: number): string {
  if (value.length <= max) return value;
  let end = max;
  const last = value.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1; // high surrogate at the cut: drop it
  return value.slice(0, end);
}
