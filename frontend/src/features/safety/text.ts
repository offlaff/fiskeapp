import type { About, Category, Decision } from "../../api/safety";

export const CATEGORY_NAMES: Record<Category, string> = {
  spam: "Søppel eller reklame",
  image: "Upassende bilde",
  sexual: "Seksuelt innhold",
  violence: "Vold eller dyremishandling",
  harassment: "Trakassering eller trusler",
  privacy: "Deler private opplysninger",
  fake: "Falsk fangst, juks eller feil opplysninger",
  copyright: "Bruker andres bilde uten lov",
  illegal: "Noe ulovlig",
  misconduct: "En administrator misbruker rollen sin",
  other: "Noe annet",
};

// The same lists as in services/reportService.js.
const CONTENT: Category[] = [
  "spam",
  "sexual",
  "violence",
  "harassment",
  "privacy",
];
export const CATEGORIES: Record<About, Category[]> = {
  catch: ["fake", ...CONTENT, "illegal", "other"],
  photo: ["image", ...CONTENT, "copyright", "illegal", "other"],
  user: ["harassment", "spam", "privacy", "fake", "illegal", "other"],
  space: ["misconduct", "harassment", "privacy", "illegal", "other"],
};

export const NEEDS_EXPLANATION: string[] = ["other", "misconduct"];

export const ABOUT_NAMES: Record<About, string> = {
  catch: "Fangst",
  photo: "Bilde",
  user: "Person",
  space: "Hvordan stedet styres",
};

export const DECISION_NAMES: Record<Decision, string> = {
  dismissed: "Ingen tiltak",
  handled: "Fulgt opp utenom appen",
  photo_hidden: "Bildet ble skjult",
  hidden: "Fangsten ble skjult",
  suspended: "Kontoen ble stengt",
};
