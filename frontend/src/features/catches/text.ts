import type { Bait, SharedCatch, Status } from "../../api/sharedCatches";

export const BAIT_NAMES: Record<Bait, string> = {
  flue: "Flue",
  sluk: "Sluk",
  wobbler: "Wobbler",
};

export const STATUS_NAMES: Record<Status, string> = {
  waiting: "Venter på godkjenning",
  approved: "Godkjent",
  returned: "Sendt tilbake",
  rejected: "Avvist",
};

const number = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 3 });

export function getTitle(item: SharedCatch) {
  const size =
    item.weight !== null
      ? `${number.format(item.weight)} kg`
      : item.length !== null && `${number.format(item.length)} cm`;
  return [item.speciesName ?? "Ukjent art", size].filter(Boolean).join(", ");
}

export function formatLength(length: number) {
  return `${number.format(length)} cm`;
}

// As it is written in the form, with a comma.
export function toField(value: number | null) {
  return value === null ? "" : String(value).replace(".", ",");
}

// The year is left out in the current season, to keep the lists short.
export function formatDay(date: string) {
  const isThisYear = date.startsWith(String(new Date().getFullYear()));
  return new Date(`${date}T12:00:00`).toLocaleDateString("nb-NO", {
    day: "numeric",
    month: "long",
    ...(!isThisYear && { year: "numeric" }),
  });
}

export function getSummary(item: SharedCatch) {
  return [
    item.name,
    formatDay(item.date),
    item.bait && BAIT_NAMES[item.bait].toLowerCase(),
  ]
    .filter(Boolean)
    .join(", ");
}

export function getSmallPhoto(photo: string) {
  return photo.includes("?") ? `${photo}&size=small` : photo;
}

// Today in the phone's own time zone, such as 2026-07-14.
export function getToday() {
  return new Intl.DateTimeFormat("sv-SE").format(new Date());
}
