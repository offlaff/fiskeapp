// Creates a vald if it does not exist, and names its owner. The owner must have
// registered first. The only way to make the first owner of a vald.
//
//   npm run vald:setup -- --slug testvald --name Testvald --river Testelva
//   npm run vald:setup -- --slug testvald --owner eier@example.com
//
// Accounts from before valds existed belong nowhere. This makes them ordinary
// members of the vald. Accounts made in the new app are never included:
//   npm run vald:setup -- --slug testvald --add-old-accounts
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

// Accounts without a vald or any membership, made before memberships were.
// createdAt is in UTC, and appliedAt is in the server's own time.
async function addOldAccounts(space) {
  if (!space.valdId) {
    throw new Error("Old accounts can only be added to a vald.");
  }
  return db.sequelize.transaction(async (transaction) => {
    const users = await db.sequelize.query(
      `SELECT users.id FROM users
      JOIN schema_migrations
        ON schema_migrations.name = '0004-copy-valds-and-members.js'
        AND users.createdAt <
          CONVERT_TZ(schema_migrations.appliedAt, @@global.time_zone, '+00:00')
      LEFT JOIN memberships ON memberships.userId = users.id
      WHERE users.valdId IS NULL AND memberships.id IS NULL
      ORDER BY users.id`,
      { type: db.sequelize.QueryTypes.SELECT, transaction },
    );
    for (const { id } of users) {
      const membership = await db.memberships.create(
        { spaceId: space.id, userId: id, role: "member", status: "active" },
        { transaction },
      );
      await updateLegacyColumns(space, membership, transaction);
      await db.auditLog.create(
        {
          action: "member.added",
          details: { by: "setup-vald" },
          spaceId: space.id,
          targetUserId: id,
        },
        { transaction },
      );
    }
    return users.map((user) => user.id);
  });
}

async function setupVald({ slug, name, river, owner, addsOldAccounts }) {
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
  return { added: addsOldAccounts ? await addOldAccounts(space) : [] };
}

if (require.main === module) {
  const text = { type: "string" };
  const { values } = parseArgs({
    options: {
      slug: text,
      name: text,
      river: text,
      owner: text,
      "add-old-accounts": { type: "boolean" },
    },
  });
  setupVald({ ...values, addsOldAccounts: values["add-old-accounts"] })
    .then(({ added }) =>
      console.log(`Done.${added.length > 0 ? ` Added ${added.length} old accounts.` : ""}`),
    )
    .catch((error) => {
      console.error("Setup failed:", error.message);
      process.exitCode = 1;
    })
    .finally(() => db.sequelize.close());
}

module.exports = { setupVald };
