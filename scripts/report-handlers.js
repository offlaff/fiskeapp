// Chooses who handles reports. They see every report in every group and vald,
// except the ones they are involved in, so there should be at least two.
//
//   npm run reports:handlers
//   npm run reports:handlers -- --add someone@example.com
//   npm run reports:handlers -- --remove someone@example.com
require("dotenv").config({ quiet: true });
const { parseArgs } = require("node:util");
const db = require("../db");
const { countUnhandled } = require("../services/reportService");

async function setHandler(email, handlesReports) {
  const user = await db.users.findOne({ where: { email } });
  if (!user) {
    throw new Error("No account has that e-mail address.");
  }
  await db.sequelize.transaction(async (transaction) => {
    await user.update({ handlesReports }, { transaction });
    await db.auditLog.create(
      {
        action: "reports.handler",
        details: { handlesReports, by: "report-handlers" },
        targetUserId: user.id,
      },
      { transaction },
    );
  });
}

async function manageHandlers({ add, remove, log = console.log } = {}) {
  if (add) await setHandler(add, true);
  if (remove) await setHandler(remove, false);
  const handlers = await db.users.findAll({
    where: { handlesReports: true, status: "active" },
    order: [["email", "ASC"]],
  });
  log(
    handlers.length === 0
      ? "NOBODY handles reports."
      : `Handles reports: ${handlers.map((user) => user.email).join(", ")}`,
  );
  const count = await countUnhandled();
  if (count > 0) {
    log(`${count} open reports cannot be seen by any of them. Add someone else.`);
  }
}

if (require.main === module) {
  const text = { type: "string" };
  const { values } = parseArgs({ options: { add: text, remove: text } });
  manageHandlers(values)
    .catch((error) => {
      console.error("Failed:", error.message);
      process.exitCode = 1;
    })
    .finally(() => db.sequelize.close());
}

module.exports = { manageHandlers };
