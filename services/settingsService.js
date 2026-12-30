// What a valdeier can change about the vald. The address (slug) is not one of
// them, because it is printed on signs.
const { AppError } = require("./errors");
const { getText } = require("./catchInput");
const { changeSpace, getSpace, record, requireAccess } = require("./spaceService");
const { setSpecies } = require("./speciesService");

const MAX_RULES = 5000;
const MAX_SPECIES = 30;
const MIN_AREA = 0.0005; // Degrees, about 50 metres from south to north.
const MAX_AREA = 5;

const invalid = (message) => new AppError(400, "invalid_settings", message);

function readName(value) {
  const name = getText(value);
  if (name.length < 2 || name.length > 60) {
    throw invalid("Navnet må ha mellom 2 og 60 tegn.");
  }
  return name;
}

function readRules(value) {
  if (typeof value !== "string" || value.trim().length > MAX_RULES) {
    throw invalid(`Fiskereglene kan ha opptil ${MAX_RULES} tegn.`);
  }
  return value.trim() || null;
}

function readCorner(corner) {
  const isValid =
    Array.isArray(corner) &&
    corner.length === 2 &&
    corner.every(Number.isFinite) &&
    Math.abs(corner[0]) <= 90 &&
    Math.abs(corner[1]) <= 180;
  if (!isValid) {
    throw invalid("Kartområdet er ugyldig.");
  }
  return corner.map((degrees) => Number(degrees.toFixed(6)));
}

// null means that the map fits the catches.
function readArea(value) {
  if (value === null) {
    return null;
  }
  const southwest = readCorner(value?.southwest);
  const northeast = readCorner(value?.northeast);
  const sizes = [0, 1].map((axis) => northeast[axis] - southwest[axis]);
  if (sizes.some((size) => size < MIN_AREA)) {
    throw invalid("Kartområdet er for lite.");
  }
  if (sizes.some((size) => size > MAX_AREA)) {
    throw invalid("Kartområdet er for stort. Zoom inn på valdet.");
  }
  return { southwest, northeast };
}

function readSpecies(value) {
  const names = Array.isArray(value) ? value.map(getText) : [];
  if (names.length < 1 || names.length > MAX_SPECIES) {
    throw invalid(`Velg mellom 1 og ${MAX_SPECIES} arter.`);
  }
  if (!names.every((name) => /^\p{L}[\p{L} -]{1,39}$/u.test(name))) {
    throw invalid("Navnet på en art må ha 2 til 40 bokstaver.");
  }
  return names;
}

const READERS = { name: readName, rules: readRules, area: readArea };

// Changes only the settings that are sent.
async function updateSettings(user, slug, body) {
  await requireAccess(user, slug, "settings.manage");
  const values = {};
  for (const [key, read] of Object.entries(READERS)) {
    if (body[key] !== undefined) {
      values[key] = read(body[key]);
    }
  }
  const species =
    body.species === undefined ? null : readSpecies(body.species);

  await changeSpace(async (options) => {
    const { transaction } = options;
    const { space } = await requireAccess(user, slug, "settings.manage", options);
    await space.update(values, { transaction });
    if (species) {
      await setSpecies(space, species, transaction);
    }
    await record(transaction, "space.settings", {
      space,
      actor: user,
      details: { sent: [...Object.keys(values), ...(species ? ["species"] : [])] },
    });
  });
  return getSpace(user, slug);
}

module.exports = { updateSettings };
