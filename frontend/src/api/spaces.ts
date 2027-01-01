import { api, ApiError } from "./client";

export type Role = "member" | "moderator" | "admin" | "owner";

// What the server says this person may do. The full list is in
// services/accessRules.js. The server checks every request again.
export type Action =
  | "members.view"
  | "members.manage"
  | "roles.giveModerator"
  | "roles.giveAdmin"
  | "roles.giveOwner"
  | "invitations.manage"
  | "catches.view"
  | "catches.submit"
  | "catches.approve"
  | "catches.correct"
  | "catches.remove"
  | "catches.export"
  | "emptyDays.submit"
  | "emptyDays.manage"
  | "settings.manage";

export type Coordinates = [latitude: number, longitude: number];
export type Area = { southwest: Coordinates; northeast: Coordinates };

export type Space = {
  slug: string;
  name: string;
  type: "group" | "vald";
  joinPolicy: "invite" | "request" | "open";
  role: Role | null;
  isWaiting: boolean;
  needsApproval: boolean;
  publicCatches: boolean;
  guestReports: boolean; // Takes catches from people without an account
  area: Area | null;
  allowed: Action[];
};

// Only when one space is asked for. The counts only for those who may know.
export type SpaceDetails = Space & {
  rules: string | null;
  species: Array<{ id: number; name: string }>; // Can be registered here
  memberCount?: number;
  waitingCount?: number;
};

export type User = {
  id: number;
  name: string;
  email: string;
  emailVerified: boolean;
  returnedCount: number; // Own catches that were sent back for correction
  openCaseCount?: number; // Only for those who handle reports
  spaces: Space[];
};

export type Member = {
  id: number;
  name: string | null;
  email?: string;
  role: Role;
  status: "active" | "waiting";
  joinedAt: string;
  isMe: boolean;
  canManage: boolean;
};

export type Invitation = {
  id: number;
  maxUses: number;
  useCount: number;
  expiresAt: string;
};

export type InvitationPreview = {
  spaceName: string;
  spaceType: Space["type"];
  invitedBy: string | null;
  memberCount: number;
  expiresAt: string;
};

const path = (slug: string) => `/spaces/${encodeURIComponent(slug)}`;

// The last answer for each, while the app is open.
const known = new Map<string, SpaceDetails>();

export async function getSpace(slug: string, signal?: AbortSignal) {
  const space = await api<SpaceDetails>("GET", path(slug), undefined, signal);
  known.set(slug, space);
  return space;
}

// For the catch form, which must also work without coverage.
export async function getSpaceOrKnown(slug: string, signal?: AbortSignal) {
  try {
    return await getSpace(slug, signal);
  } catch (error) {
    const space = known.get(slug);
    if (space && error instanceof ApiError && error.status === 0) return space;
    throw error;
  }
}
export const createGroup = (name: string) =>
  api<Space>("POST", "/spaces", { name });
export const joinSpace = (slug: string) =>
  api<Space>("POST", `${path(slug)}/join`);
export const getSignAddress = (slug: string, signal?: AbortSignal) =>
  api<{ url: string }>("GET", `${path(slug)}/sign`, undefined, signal);
export const updateSettings = (
  slug: string,
  settings: {
    name: string;
    rules: string;
    area: Area | null;
    species: string[];
  },
) => api<SpaceDetails>("PATCH", `${path(slug)}/settings`, settings);
export const leaveSpace = (slug: string) => api("POST", `${path(slug)}/leave`);

export const getMembers = (slug: string, signal?: AbortSignal) =>
  api<Member[]>("GET", `${path(slug)}/members`, undefined, signal);
export const acceptMember = (slug: string, id: number) =>
  api("POST", `${path(slug)}/members/${id}/accept`);
export const changeRole = (slug: string, id: number, role: Role) =>
  api("PATCH", `${path(slug)}/members/${id}`, { role });
export const removeMember = (slug: string, id: number) =>
  api("DELETE", `${path(slug)}/members/${id}`);

export const getInvitations = (slug: string, signal?: AbortSignal) =>
  api<Invitation[]>("GET", `${path(slug)}/invitations`, undefined, signal);
export const createInvitation = (slug: string, maxUses: number, days: number) =>
  api<Invitation & { token: string }>("POST", `${path(slug)}/invitations`, {
    maxUses,
    days,
  });
export const revokeInvitation = (slug: string, id: number) =>
  api("DELETE", `${path(slug)}/invitations/${id}`);

export const previewInvitation = (token: string, signal?: AbortSignal) =>
  api<InvitationPreview>(
    "GET",
    `/invitations/${encodeURIComponent(token)}`,
    undefined,
    signal,
  );
export const acceptInvitation = (token: string) =>
  api<Space>("POST", `/invitations/${encodeURIComponent(token)}/accept`);
