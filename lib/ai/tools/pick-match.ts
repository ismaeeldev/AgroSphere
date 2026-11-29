// F-2701: choosing ONE item from name matches for a dose answer. Two similarly named agrochemicals can have very different rates, so the tool never
// silently takes the first alphabetical match: an exact (case-insensitive) name wins; otherwise a single match is used; several matches are
// reported back so the farmer (through the model) picks one.
export type PickResult<T> = { kind: "one"; item: T } | { kind: "ambiguous"; names: string[] } | { kind: "none" };

export function pickByName<T>(items: readonly T[], typed: string, nameOf: (t: T) => string, max = 5): PickResult<T> {
  if (items.length === 0) return { kind: "none" };
  const want = typed.trim().toLowerCase();
  const exact = items.filter((i) => nameOf(i).trim().toLowerCase() === want);
  if (exact.length === 1) return { kind: "one", item: exact[0] };
  const pool = exact.length > 1 ? exact : items;
  if (pool.length === 1) return { kind: "one", item: pool[0] };
  return { kind: "ambiguous", names: pool.slice(0, max).map(nameOf) };
}
