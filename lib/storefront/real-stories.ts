// F-2767: the seeded sample stories (invented names and yield claims) must never be shown on a real store, EACH ONE individually: adding one real
// testimonial must not bring the invented ones back. The demo store keeps its samples (they are labelled as demo data there).
export const SEEDED_STORY_NAMES: ReadonlySet<string> = new Set(["Ahmed Khan", "Sarah Jenkins", "Rajesh Kumar"]);

export function realStories<T extends { name: string }>(items: readonly T[], isDemoStore: boolean): T[] {
  return isDemoStore ? [...items] : items.filter((i) => !SEEDED_STORY_NAMES.has(i.name));
}
