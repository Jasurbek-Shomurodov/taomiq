/**
 * The dishes this browser chose last on the menu (the board and the 30 days), newest first: the quick dish search lists
 * them first (docs/plans/menu-editing-ease.md, item 2). Kept in localStorage; nothing is sent anywhere. A browser that
 * refuses storage simply has no recent dishes.
 */
const KEY = "taomiq.admin.menu.recentDishes";
const KEEP = 8;

export function readRecentDishes(): string[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === "string").slice(0, KEEP) : [];
  } catch {
    return [];
  }
}

export function rememberDish(id: string) {
  try {
    const list = [id, ...readRecentDishes().filter((other) => other !== id)].slice(0, KEEP);
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Storage full or blocked: the list stays as it was.
  }
}
