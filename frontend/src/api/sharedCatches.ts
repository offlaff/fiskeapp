import { api, apiFile } from "./client";
import type { Space } from "./spaces";

export type Bait = "flue" | "sluk" | "wobbler" | "mark";
export type Sex = "male" | "female";
export type Origin = "wild" | "marked" | "farmed";
export type Status = "waiting" | "approved" | "returned" | "rejected";
export type Position = { latitude: number; longitude: number };

// The server leaves out what this person may not know. A hidden position has
// location "hidden", and position is null unless they may see it.
export type SharedCatch = {
  id: number;
  name: string | null; // Missing when the person has deleted their account.
  speciesId: number | null;
  speciesName: string | null;
  weight: number | null;
  length: number | null;
  date: string;
  bait: Bait | null;
  baitInfo: string | null;
  sex: Sex | null;
  origin: Origin | null;
  released: boolean | null;
  location: "exact" | "hidden" | "none";
  position: Position | null;
  photo: string | null;
  // null when only the person who registered it can see it
  space: Pick<Space, "slug" | "name" | "type"> | null;
  status: Status | null;
  isMine: boolean;
  can: {
    edit: boolean;
    delete: boolean;
    remove: boolean;
    review: boolean;
    return: boolean; // Send it back to the person who registered it
    report: boolean;
    block: boolean;
  };
  // Only to the person who registered it, when something is hidden after a
  // report. The note says why.
  moderation?: "photo_hidden" | "hidden";
  moderationNote?: string | null;
  isFromGuest?: boolean; // Sent without an account. Only to those who approve
  revision?: number;
  reviewNote?: string | null;
};

// Somebody who fished in a vald for a day without catching anything.
export type EmptyDay = {
  id: number;
  name: string | null; // Missing when the person has deleted their account.
  date: string;
  hasAccount: boolean;
};

export type Species = { id: number; name: string };

export type CatchList = {
  catches: SharedCatch[];
  isCut: boolean;
  years: number[];
  species: Species[];
};

// One year and species. weight is the sum for the ones that were weighed.
export type SeasonRow = {
  year: number | null;
  speciesId: number | null;
  speciesName: string | null;
  count: number;
  weighed: number;
  weight: number;
  released: number;
};

const space = (slug: string) => `/spaces/${encodeURIComponent(slug)}`;

export const getCatches = (slug: string, query: string, signal?: AbortSignal) =>
  api<CatchList>("GET", `${space(slug)}/catches?${query}`, undefined, signal);
export const getSeasons = (slug: string, signal?: AbortSignal) =>
  api<SeasonRow[]>("GET", `${space(slug)}/seasons`, undefined, signal);
export const downloadCatches = (
  slug: string,
  year: string,
  withHidden: boolean,
) => apiFile("POST", `${space(slug)}/export`, { year, withHidden });
export const getOwnCatches = (signal?: AbortSignal) =>
  api<SharedCatch[]>("GET", "/catches", undefined, signal);
export const getWaitingCatches = (slug: string, signal?: AbortSignal) =>
  api<SharedCatch[]>("GET", `${space(slug)}/waiting`, undefined, signal);
export const getCatch = (id: string, signal?: AbortSignal) =>
  api<SharedCatch>("GET", `/catches/${encodeURIComponent(id)}`, undefined, signal);
// The common ones. A space's own are in SpaceDetails.
export const getSpecies = (signal?: AbortSignal) =>
  api<Species[]>("GET", "/species", undefined, signal);

export const createCatch = (slug: string, form: FormData) =>
  api<SharedCatch>("POST", `${space(slug)}/catches`, form);
export const createGuestCatch = (slug: string, form: FormData) =>
  api("POST", `${space(slug)}/guest-catches`, form);
export const sendEmptyDay = (
  slug: string,
  day: { name: string; date: string; submissionId: string },
) => api("POST", `${space(slug)}/empty-days`, day);
export const getEmptyDays = (slug: string, signal?: AbortSignal) =>
  api<{ days: EmptyDay[]; isCut: boolean }>(
    "GET",
    `${space(slug)}/empty-days`,
    undefined,
    signal,
  );
export const deleteEmptyDay = (slug: string, id: number) =>
  api("DELETE", `${space(slug)}/empty-days/${id}`);
export const updateCatch = (id: number, form: FormData) =>
  api<SharedCatch>("PATCH", `/catches/${id}`, form);
export const deleteCatch = (id: number) => api("DELETE", `/catches/${id}`);
export const removeCatch = (id: number) => api("POST", `/catches/${id}/remove`);
export const reviewCatch = (
  id: number,
  review: { status: Status; revision: number; note: string },
) => api("POST", `/catches/${id}/review`, review);
