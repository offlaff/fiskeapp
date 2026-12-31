import { api } from "./client";
import type { Space } from "./spaces";

export type About = "catch" | "photo" | "user" | "space";
export type Category =
  | "spam"
  | "image"
  | "sexual"
  | "violence"
  | "harassment"
  | "privacy"
  | "fake"
  | "copyright"
  | "illegal"
  | "misconduct"
  | "other";
export type Decision =
  | "dismissed"
  | "handled"
  | "photo_hidden"
  | "hidden"
  | "suspended";
export type Moderation = "visible" | "photo_hidden" | "hidden";

export type ReportInput = {
  about: About;
  category: string;
  explanation: string;
};

export type Safety = {
  blocked: Array<{ id: number; label: string | null; createdAt: string }>;
  reported: Array<{
    id: number;
    about: About;
    category: Category;
    spaceName: string | null;
    createdAt: string;
    isResolved: boolean;
  }>;
};

// Reports about the same thing. "gone" means that it has been deleted. Who
// reported is never sent.
export type Case = {
  id: number;
  kind: "catch" | "user" | "space" | "gone";
  isUrgent: boolean;
  space: Pick<Space, "name" | "type"> | null;
  catch: {
    name: string | null;
    speciesName: string | null;
    weight: number | null;
    length: number | null;
    date: string;
    baitInfo: string | null;
    photo: string | null;
    moderation: Moderation;
    moderationNote: string | null;
    revision: number | null;
  } | null;
  person: { name: string | null; isSuspended: boolean } | null;
  decisions: Decision[];
  reports: Array<{
    id: number;
    about: About;
    category: Category;
    explanation: string | null;
    createdAt: string;
    isChanged: boolean;
  }>;
  decision?: Decision;
  resolvedAt?: string;
};

const member = (slug: string, id: number) =>
  `/spaces/${encodeURIComponent(slug)}/members/${id}`;

export const reportCatch = (id: number, input: ReportInput) =>
  api("POST", `/catches/${id}/report`, input);
export const reportMember = (slug: string, id: number, input: ReportInput) =>
  api("POST", `${member(slug, id)}/report`, input);
export const reportSpace = (slug: string, input: ReportInput) =>
  api("POST", `/spaces/${encodeURIComponent(slug)}/report`, input);

export const blockCatchOwner = (id: number) =>
  api("POST", `/catches/${id}/block`);
export const blockMember = (slug: string, id: number) =>
  api("POST", `${member(slug, id)}/block`);
export const removeBlock = (id: number) => api("DELETE", `/blocks/${id}`);

export const getSafety = (signal?: AbortSignal) =>
  api<Safety>("GET", "/safety", undefined, signal);

export const getCases = (signal?: AbortSignal) =>
  api<{ open: Case[]; closed: Case[] }>("GET", "/cases", undefined, signal);
export const decideCase = (
  item: Case,
  answer: { decision: Decision; note: string; closesAccount: boolean },
) =>
  api("POST", "/cases/decide", {
    ...answer,
    reportIds: item.reports.map(({ id }) => id),
    revision: item.catch?.revision,
  });
export const undoCase = (item: Case, what: "catch" | "account") =>
  api("POST", "/cases/undo", {
    what,
    reportIds: item.reports.map(({ id }) => id),
  });
