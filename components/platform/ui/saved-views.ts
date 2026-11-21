// Saved list views: named query strings persisted per list in localStorage (per-viewer convenience only, never authoritative).
// Pure helpers take the storage object so they are unit-testable; every access is try/catch (private windows throw).
export interface SavedView { name: string; query: string }
const key = (list: string) => `agro-sa-views:${list}`;
const MAX = 12;

type Store = Pick<Storage, "getItem" | "setItem">;

export function readViews(list: string, store: Store): SavedView[] {
  try {
    const raw = store.getItem(key(list));
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? v.filter((x): x is SavedView => !!x && typeof x.name === "string" && typeof x.query === "string").slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/** Saves (or overwrites by case-insensitive name). Returns the new list, or null when the name is empty or storage failed. */
export function saveView(list: string, view: SavedView, store: Store): SavedView[] | null {
  const name = view.name.trim().slice(0, 40);
  if (!name) return null;
  const next = [...readViews(list, store).filter((v) => v.name.toLowerCase() !== name.toLowerCase()), { name, query: view.query.replace(/^\?/, "") }].slice(-MAX);
  try {
    store.setItem(key(list), JSON.stringify(next));
    return next;
  } catch {
    return null;
  }
}

export function deleteView(list: string, name: string, store: Store): SavedView[] {
  const next = readViews(list, store).filter((v) => v.name !== name);
  try {
    store.setItem(key(list), JSON.stringify(next));
  } catch {
    /* storage unavailable: the view simply stays */
  }
  return next;
}
