import type { CatchFields } from "./draft";
import { getToday } from "./text";

export type FieldErrors = Partial<Record<string, string>>;

// Finds the usual mistakes before the catch is sent, also without coverage.
// The server checks everything again, in services/catchInput.js, and its limits
// and messages should be the same.
export function checkFields(
  fields: CatchFields,
  needsName = true,
): FieldErrors {
  const errors: FieldErrors = {};
  const isWrong = (text: string, min: number, max: number) => {
    if (!text.trim()) return false;
    const value = /^\d{1,4}([.,]\d{1,20})?$/.test(text.trim())
      ? Number(text.trim().replace(",", "."))
      : NaN;
    return !(value >= min && value <= max);
  };

  if (!fields.slug) errors.slug = "Velg gruppe eller vald.";
  if (!fields.speciesId) errors.speciesId = "Velg en art.";
  if (!fields.weight.trim() && !fields.length.trim()) {
    errors.weight = "Fyll inn vekt eller lengde.";
  } else if (isWrong(fields.weight, 0.001, 100)) {
    errors.weight =
      "Vekten må være et tall opp til 100 kg, for eksempel 5,8.";
  }
  if (isWrong(fields.length, 1, 300)) {
    errors.length =
      "Lengden må være et tall opp til 300 cm, for eksempel 84.";
  }
  if (!fields.date) errors.date = "Velg en dato.";
  else if (fields.date > getToday()) {
    errors.date = "Datoen kan ikke være fram i tid.";
  }
  if (needsName && !fields.name.trim()) errors.name = "Skriv navnet på fiskeren.";
  return errors;
}
