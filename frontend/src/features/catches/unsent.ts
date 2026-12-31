import type { CatchFields } from "./draft";

// Catches the person has sent, but that the server has not received yet. Like
// the draft, they hold positions: only the person who wrote them sees them, and
// they are deleted on logout.
export type UnsentCatch = {
  fields: CatchFields;
  // Why the server refused it. It then waits for the person, and is not sent
  // again by itself.
  error: string | null;
};

const getKey = (userId: number) => `fiskeapp.unsent.${userId}`;

export function loadUnsent(userId: number): UnsentCatch[] {
  try {
    const items: unknown = JSON.parse(
      localStorage.getItem(getKey(userId)) ?? "[]",
    );
    return Array.isArray(items) ? (items as UnsentCatch[]) : [];
  } catch {
    return [];
  }
}

// False when there is no room for them, and what was there before is kept.
export function saveUnsent(userId: number, items: UnsentCatch[]) {
  try {
    if (items.length === 0) localStorage.removeItem(getKey(userId));
    else localStorage.setItem(getKey(userId), JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

export function clearUnsent(userId: number) {
  saveUnsent(userId, []);
}
