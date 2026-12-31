import { toBlob } from "./photo";

// The unfinished form, kept on the phone until the catch is saved. It holds a
// position, so it is only shown to the person who wrote it and is deleted when
// they log out.
export type CatchFields = {
  slug: string;
  name: string;
  speciesId: string;
  weight: string;
  length: string;
  date: string;
  bait: string;
  baitInfo: string;
  released: string;
  location: "exact" | "hidden";
  latitude: number | null;
  longitude: number | null;
  // A new photo as a data: address, already made smaller.
  photo: string | null;
  // The server uses it to recognise a form that is sent twice.
  submissionId: string;
};

const KEY = "fiskeapp.draft";

export function createSubmissionId() {
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export function loadDraft(userId: number): CatchFields | null {
  try {
    const draft = JSON.parse(localStorage.getItem(KEY) ?? "null") as {
      userId: number;
      fields: CatchFields;
    } | null;
    return draft?.userId === userId ? draft.fields : null;
  } catch {
    return null;
  }
}

// Returns what was kept. The photo can be too big for a full phone.
export function saveDraft(userId: number, fields: CatchFields) {
  for (const photo of [fields.photo, null]) {
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify({ userId, fields: { ...fields, photo } }),
      );
      return photo === fields.photo ? "all" : "withoutPhoto";
    } catch {
      // Try again without the photo.
    }
  }
  return "nothing";
}

export function clearDraft() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage is switched off, so there is nothing to clear.
  }
}

// As the server wants it.
export async function toForm(fields: CatchFields) {
  const { slug: _slug, photo, latitude, longitude, ...texts } = fields;
  const form = new FormData();
  for (const [name, value] of Object.entries(texts)) form.append(name, value);
  form.append("latitude", latitude === null ? "" : latitude.toFixed(7));
  form.append("longitude", longitude === null ? "" : longitude.toFixed(7));
  if (photo) form.append("image", await toBlob(photo), "photo.jpg");
  return form;
}
