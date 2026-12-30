// Fills an empty staging or development database with made-up valds, users and
// catches. Every user gets the password in SEED_PASSWORD.
//
//   SEED_PASSWORD=... npm run db:seed
require("dotenv").config({ quiet: true });
const bcrypt = require("bcrypt");

// A made-up fishing area, around the made-up catches.
const AREA = { southwest: [59.47, 6.23], northeast: [59.49, 6.27] };
const VALDS = [
  { name: "kvaestad", river: "suldalslaagen", slug: "kvaestad", area: AREA },
  { name: "Testvald", river: "Testelva", slug: "testvald", area: AREA },
];

async function seed({ password = process.env.SEED_PASSWORD } = {}) {
  if (!/_(staging|dev|test)$/.test(process.env.DB || "")) {
    throw new Error("The name in DB must end in _staging, _dev or _test.");
  }
  if (!password || password.length < 12) {
    throw new Error("Set SEED_PASSWORD to at least 12 characters.");
  }
  const db = require("../db");
  const { createVald } = require("../services/spaceService");
  for (const model of [db.vald, db.users, db.pins, db.species]) {
    if ((await model.count()) > 0) {
      throw new Error("The database already has data.");
    }
  }

  const hash = await bcrypt.hash(password, 10);
  const year = new Date().getFullYear();
  const [laks, , sjoorret] = await db.species.bulkCreate([
    { name: "Laks" },
    { name: "Fjellørret" },
    { name: "Sjøørret" },
  ]);

  for (const values of VALDS) {
    const space = await createVald(values);
    const [admin, member] = await db.users.bulkCreate(
      ["admin", "user"].map((role) => ({
        username: `${values.slug}-${role}`,
        fullName: `Test ${role}`,
        email: `${values.slug}-${role}@example.com`,
        password: hash,
        role,
        valdId: space.valdId,
      })),
    );
    await db.memberships.bulkCreate(
      [admin, member].map((user) => ({
        spaceId: space.id,
        userId: user.id,
        role: user === admin ? "admin" : "member",
      })),
    );
    const pin = {
      name: "Test Fisker",
      latitude: 59.48,
      longitude: 6.25,
      length: 82,
      weight: 5.4,
      bait: "flue",
      baitInfo: "Testflue",
      date: `${year}-07-01`,
      published: true,
      userId: member.id,
      speciesId: laks.id,
      valdId: space.valdId,
    };
    const pins = await db.pins.bulkCreate([
      pin,
      { ...pin, date: `${year - 1}-08-12`, speciesId: sjoorret.id },
      { ...pin, name: "Uten Eier", latitude: 59.481, userId: null },
      { ...pin, name: "Venter Godkjenning", published: false },
    ]);
    await db.catchShares.bulkCreate(
      pins.map(({ id, published }) => ({
        pinId: id,
        spaceId: space.id,
        status: published ? "approved" : "waiting",
        location: "exact",
      })),
    );
  }
}

if (require.main === module) {
  seed()
    .then(() => console.log("Test data is in place."))
    .catch((error) => {
      console.error("Seeding failed:", error.message);
      process.exitCode = 1;
    })
    // db.js may not have been loaded if a check above failed.
    .finally(() => require("../db").sequelize.close());
}

module.exports = { seed };
