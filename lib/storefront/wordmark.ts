/**
 * Module 7.1 — splits a store name into the two-tone wordmark the original single-tenant logo
 * rendered as "Agro<span>Sphere</span>": at the last space if there is one ("Green Valley Agro"
 * -> ["Green Valley ", "Agro"]), otherwise at the last lowercase->Uppercase boundary
 * ("AgroSphere" -> ["Agro", "Sphere"]). A name with neither renders as one run ([name, ""]).
 *
 * The text is always the tenant's own `Tenant.name`, never a literal — a single source of truth
 * for the brand string. (PROJECT-STATE.md's Module 1.4 lesson: a split wordmark is exactly how
 * the old "Agri<span>Vision</span>" leftover evaded grep; there is no literal left to drift now.)
 *
 * Client-safe (no server imports) — used by the client navbar and the server footer alike.
 */
export function splitWordmark(name: string): [string, string] {
  const trimmed = name.trim();
  const lastSpace = trimmed.lastIndexOf(" ");
  if (lastSpace > 0) return [trimmed.slice(0, lastSpace + 1), trimmed.slice(lastSpace + 1)];
  for (let i = trimmed.length - 1; i > 0; i--) {
    const ch = trimmed[i];
    const prev = trimmed[i - 1];
    if (ch >= "A" && ch <= "Z" && prev >= "a" && prev <= "z") {
      return [trimmed.slice(0, i), trimmed.slice(i)];
    }
  }
  return [trimmed, ""];
}
