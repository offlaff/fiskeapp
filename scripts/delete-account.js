// Deletes an account for someone who has asked for it and cannot do it in the
// app, or again after an older backup was restored. See docs/PRIVACY.md.
// Without --apply it only shows what would happen.
//
//   npm run account:delete -- --email person@example.com
//   npm run account:delete -- --id 12 --apply
require("dotenv").config({ quiet: true });
const { parseArgs } = require("node:util");
const db = require("../db");
const {
  deleteAccount,
  previewDeletion,
} = require("../services/accountDeletionService");

async function run({ email, id, apply }) {
  if (Boolean(email) === Boolean(id)) {
    throw new Error("Give either --email or --id.");
  }
  const user = await db.users.findOne({
    where: email ? { email } : { id: Number(id) || 0 },
  });
  if (!user) {
    throw new Error("There is no such account.");
  }
  return apply ? deleteAccount(user) : previewDeletion(user);
}

if (require.main === module) {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      id: { type: "string" },
      apply: { type: "boolean" },
    },
  });
  run(values)
    .then((result) => {
      console.log(result);
      console.log(
        values.apply ? "Deleted." : "Nothing is deleted. Add --apply to do it.",
      );
    })
    .catch((error) => {
      console.error("Failed:", error.message);
      process.exitCode = 1;
    })
    .finally(() => db.sequelize.close());
}

module.exports = { run };
