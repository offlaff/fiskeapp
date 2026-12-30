import type { Role, Space } from "../../api/spaces";

export const ROLE_NAMES: Record<Role, string> = {
  member: "Medlem",
  moderator: "Moderator",
  admin: "Administrator",
  owner: "Eier",
};

export function getRoleName(role: Role, type: Space["type"]) {
  return role === "owner" && type === "vald" ? "Valdeier" : ROLE_NAMES[role];
}

export function getTypeName(type: Space["type"]) {
  return type === "vald" ? "Vald" : "Gruppe";
}

export function formatDate(value: string) {
  return new Date(value).toLocaleDateString("nb-NO", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
