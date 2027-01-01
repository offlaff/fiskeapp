// Reads and checks a catch form. The phone sends every field as text.
const { AppError } = require("./errors");

const BAITS = ["flue", "sluk", "wobbler", "mark"];
const SEXES = ["male", "female"];
const ORIGINS = ["wild", "marked", "farmed"];
const MAX_WEIGHT = 100;
const MAX_LENGTH = 300;

function getText(value) {
  return typeof value === "string" ? value.trim() : "";
}

// Accepts a comma, as Norwegians write it. NaN when it is not a number.
function getNumber(value) {
  const text = getText(value);
  if (!text) {
    return null;
  }
  return /^-?\d{1,4}([.,]\d{1,20})?$/.test(text)
    ? Number(text.replace(",", "."))
    : NaN;
}

function isWithin(value, min, max) {
  return value === null || (value >= min && value <= max);
}

// Today's date in Norway, such as 2026-07-14.
function getToday(now = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Oslo" }).format(
    now,
  );
}

function isDate(text) {
  const date = new Date(`${text}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(text) &&
    !Number.isNaN(date.getTime()) &&
    date.toISOString().startsWith(text)
  );
}

// A catch whose fisher has deleted the account has no name, and can be corrected
// without anyone writing it back.
function readCatch(body, speciesIds, { needsName = true } = {}) {
  const values = {
    name: getText(body.name) || null,
    speciesId: Number(getText(body.speciesId)),
    weight: getNumber(body.weight),
    length: getNumber(body.length),
    date: getText(body.date),
    bait: getText(body.bait) || null,
    baitInfo: getText(body.baitInfo) || null,
    sex: getText(body.sex) || null,
    origin: getText(body.origin) || null,
    released: { true: true, false: false }[getText(body.released)] ?? null,
    latitude: getNumber(body.latitude),
    longitude: getNumber(body.longitude),
  };
  const location = getText(body.location);
  const hasPosition = values.latitude !== null || values.longitude !== null;

  // The field each one belongs to, so the form can show the message there.
  const checks = [
    [
      "name",
      values.name === null ? !needsName : values.name.length <= 100,
      "Skriv navnet på fiskeren",
    ],
    ["speciesId", speciesIds.includes(values.speciesId), "Velg en art"],
    [
      "weight",
      values.weight !== null || values.length !== null,
      "Fyll inn vekt eller lengde",
    ],
    [
      "weight",
      isWithin(values.weight, 0.001, MAX_WEIGHT),
      `Vekten må være et tall opp til ${MAX_WEIGHT} kg, for eksempel 5,8`,
    ],
    [
      "length",
      isWithin(values.length, 1, MAX_LENGTH),
      `Lengden må være et tall opp til ${MAX_LENGTH} cm, for eksempel 84`,
    ],
    [
      "date",
      isDate(values.date) && values.date >= "1900-01-01",
      "Velg en dato",
    ],
    [
      "date",
      !isDate(values.date) || values.date <= getToday(),
      "Datoen kan ikke være fram i tid",
    ],
    [
      "bait",
      values.bait === null || BAITS.includes(values.bait),
      "Velg et agn",
    ],
    ["sex", values.sex === null || SEXES.includes(values.sex), "Velg kjønn"],
    [
      "origin",
      values.origin === null || ORIGINS.includes(values.origin),
      "Velg om fisken er vill, merket eller oppdrett",
    ],
    [
      "baitInfo",
      (values.baitInfo ?? "").length <= 200,
      "Teksten om agnet er for lang",
    ],
    [
      "position",
      !hasPosition ||
        (values.latitude !== null &&
          values.longitude !== null &&
          isWithin(values.latitude, -90, 90) &&
          isWithin(values.longitude, -180, 180)),
      "Stedet på kartet er ugyldig",
    ],
    [
      "location",
      !hasPosition || ["exact", "hidden"].includes(location),
      "Velg om stedet skal vises eller skjules",
    ],
  ];
  const errors = checks
    .filter(([, isOk]) => !isOk)
    .map(([field, , text]) => [field, `${text}.`]);
  if (errors.length > 0) {
    throw new AppError(
      400,
      "invalid_catch",
      errors.map(([, text]) => text).join(" "),
      Object.fromEntries(errors),
    );
  }
  return { values, location: hasPosition ? location : "hidden" };
}

module.exports = { getText, getToday, isDate, readCatch };
