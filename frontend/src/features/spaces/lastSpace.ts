import type { User } from "../../api/spaces";

// The group or vald this person opened last on this device. It stays after
// they log out, so that the next login opens its map.
const KEY = "fiskeapp.lastSpace";

export function saveLastSpace(userId: number, slug: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ userId, slug }));
  } catch {
    // Storage is switched off. The login then opens the list.
  }
}

export function clearLastSpace() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage is switched off, so there is nothing to clear.
  }
}

function loadLastSpace(userId: number) {
  try {
    const last = JSON.parse(localStorage.getItem(KEY) ?? "null") as {
      userId: number;
      slug: string;
    } | null;
    return last?.userId === userId ? last.slug : null;
  } catch {
    return null;
  }
}

// Where a login goes when the person was not on their way to anything else: the
// map they used last, or their only one, or else the list to choose from.
export function getHomePath(user: User) {
  const spaces = user.spaces.filter((space) => space.role);
  const last = loadLastSpace(user.id);
  const space =
    spaces.find(({ slug }) => slug === last) ??
    (spaces.length === 1 ? spaces[0] : undefined);
  return space ? `/app/sted/${space.slug}` : "/app";
}
