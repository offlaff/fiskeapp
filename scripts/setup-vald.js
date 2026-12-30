// Creates a vald if it does not exist, and names its owner. The owner must have
// registered first. The only way to make the first owner of a vald.
//
//   npm run vald:setup -- --slug testvald --name Testvald --river Testelva
//   npm run vald:setup -- --slug testvald --owner eier@example.com
require("dotenv").config({ quiet: true });
const { parseArgs } = require("node:util");
const db = require("../db");
const { createVald, updateLegacyColumns } = require("../services/spaceService");

async function setOwner(space, email) {
  const user = await db.users.findOne({ where: { email } });
  if (!user) {
    throw new Error("No account has that e-mail address.");
  }
  await db.sequelize.transaction(async (transaction) => {
    const [membership] = await db.memberships.findOrCreate({
      where: { spaceId: space.id, userId: user.id },
      transaction,
    });
    await membership.update(
      { role: "owner", status: "active" },
      { transaction },
    );
    await updateLegacyColumns(space, membership, transaction);
    await db.auditLog.create(
      {
        action: "member.role",
        details: { to: "owner", by: "setup-vald" },
        spaceId: space.id,
        targetUserId: user.id,
      },
      { transaction },
    );
  });
}

async function setupVald({ slug, name, river, owner }) {
  if (!/^[a-z0-9-]+$/.test(slug ?? "")) {
    throw new Error("Give --slug, with only a-z, 0-9 and -.");
  }
  let space = await db.spaces.findOne({ where: { slug } });
  if (!space) {
    if (!name || !river) {
      throw new Error("A new vald needs --name and --river.");
    }
    space = await createVald({ name, river, slug });
  }
  if (space.type !== "vald") {
    throw new Error("That address belongs to a group.");
  }
  if (owner) {
    await setOwner(space, owner);
  }
}

if (require.main === module) {
  const text = { type: "string" };
  const { values } = parseArgs({
    options: { slug: text, name: text, river: text, owner: text },
  });
  setupVald(values)
    .then(() => console.log("Done."))
    .catch((error) => {
      console.error("Setup failed:", error.message);
      process.exitCode = 1;
    })
    .finally(() => db.sequelize.close());
}

module.exports = { setupVald };
