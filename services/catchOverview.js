// Totals and the downloadable list for a group or a vald. Both hold only
// approved catches, so they say nothing about what still waits for approval,
// and none that are hidden after a report. A block changes nothing here.
const db = require("../db");
const { requireAccess, record } = require("./spaceService");
const {
  describeCatch,
  DETAILS,
  findOpenSpace,
  getFilter,
  IS_NOT_HIDDEN,
  SHARE,
} = require("./catchService");

const { col, fn, literal } = db.sequelize.constructor;

const approvedIn = (space) => ({
  ...SHARE,
  where: { spaceId: space.id, status: "approved" },
});

// One row for each year and species. Never uses or mentions positions or names.
async function getSeasons(user, slug) {
  const { space } = await findOpenSpace(user, slug);
  const rows = await db.pins.findAll({
    where: IS_NOT_HIDDEN,
    include: [
      { ...approvedIn(space), include: [], attributes: [] },
      { model: db.species, as: "species", attributes: [] },
    ],
    attributes: [
      [fn("YEAR", col("date")), "year"],
      "speciesId",
      [col("species.name"), "speciesName"],
      [fn("COUNT", col("pins.id")), "count"],
      // Old catches may have 0 where the weight is unknown.
      [fn("COUNT", literal("NULLIF(pins.weight, 0)")), "weighed"],
      [fn("SUM", col("pins.weight")), "weight"],
      [fn("SUM", literal("pins.released = 1")), "released"],
    ],
    group: ["year", "speciesId", "species.name"],
    raw: true,
  });
  return rows
    .map((row) => ({
      year: row.year,
      speciesId: row.speciesId,
      speciesName: row.speciesName,
      count: Number(row.count),
      weighed: Number(row.weighed),
      weight: Number(row.weight ?? 0),
      released: Number(row.released ?? 0),
    }))
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.count - a.count);
}

const BAIT_NAMES = { flue: "Flue", sluk: "Sluk", wobbler: "Wobbler", mark: "Mark" };
const SEX_NAMES = { male: "Hann", female: "Hunn" };
const ORIGIN_NAMES = { wild: "Vill", marked: "Merket", farmed: "Oppdrett" };
const LOCATION_NAMES = { exact: "Vist", hidden: "Skjult", none: "Ikke oppgitt" };

// Six decimals is about 10 centimetres.
const roundDegrees = (value) =>
  value === undefined ? value : Number(value.toFixed(6));

const COLUMNS = [
  ["Dato", (item) => item.date],
  ["Fisker", (item) => item.name],
  ["Art", (item) => item.speciesName],
  ["Kjønn", (item) => SEX_NAMES[item.sex]],
  ["Type", (item) => ORIGIN_NAMES[item.origin]],
  ["Vekt (kg)", (item) => item.weight],
  ["Lengde (cm)", (item) => item.length],
  ["Agn", (item) => BAIT_NAMES[item.bait] ?? "Annet"],
  ["Mer om agnet", (item) => item.baitInfo],
  ["Sluppet ut", ({ released }) => ({ true: "Ja", false: "Nei" })[released]],
  ["Sted", (item) => LOCATION_NAMES[item.location]],
  ["Breddegrad", (item) => roundDegrees(item.position?.latitude)],
  ["Lengdegrad", (item) => roundDegrees(item.position?.longitude)],
];

// For Excel in Norwegian: semicolons between columns and a decimal comma.
function toCell(value) {
  if (typeof value === "number") {
    return String(value).replace(".", ",");
  }
  const text = String(value ?? "");
  // Excel would run text that starts like this as a formula.
  const safe = /^\s*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function toCsv(items) {
  const rows = [
    COLUMNS.map(([title]) => title),
    ...items.map((item) => COLUMNS.map(([, read]) => read(item))),
  ];
  const lines = rows.map((row) => row.map(toCell).join(";"));
  return `\uFEFF${lines.join("\r\n")}\r\n`; // The mark tells Excel it is UTF-8.
}

// A file is easily passed on, so hidden positions are left out unless they are
// asked for. Even then, only someone who sees them in the app gets them.
async function exportCatches(user, slug, { year, withHidden }) {
  const { space, role } = await requireAccess(user, slug, "catches.export");
  const filter = getFilter({ year: String(year ?? "") });
  const pins = await db.pins.findAll({
    where: { ...filter, ...IS_NOT_HIDDEN },
    include: [...DETAILS, approvedIn(space)],
    order: [
      ["date", "ASC"],
      ["id", "ASC"],
    ],
  });
  const items = pins.map((pin) => {
    const item = describeCatch(pin, user, role);
    const isLeftOut = item.location === "hidden" && withHidden !== true;
    return isLeftOut ? { ...item, position: null } : item;
  });
  await record(undefined, "catches.exported", {
    space,
    actor: user,
    details: {
      count: items.length,
      year: filter.date ? Number(year) : null,
      withHidden: withHidden === true,
    },
  });
  return toCsv(items);
}

module.exports = { exportCatches, getSeasons, toCsv };
