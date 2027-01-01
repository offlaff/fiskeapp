// Days when somebody fished in a vald without catching anything. The vald needs
// them to know how much is fished there, not only what is caught.
const { Op } = require("sequelize");
const db = require("../db");
const { can } = require("./accessRules");
const { getText, getToday, isDate } = require("./catchInput");
const { readSubmissionId } = require("./catchService");
const { AppError } = require("./errors");
const { requireGuestAccess } = require("./guestService");
const { changeSpace, findSpace, record, requireAccess } = require("./spaceService");

const MAX_LISTED = 1000;

function readDay(body) {
  const name = getText(body.name);
  const date = getText(body.date);
  const fields = {
    ...((!name || name.length > 100) && { name: "Skriv navnet på fiskeren." }),
    ...((!isDate(date) || date < "1900-01-01") && { date: "Velg en dato." }),
    ...(isDate(date) &&
      date > getToday() && { date: "Datoen kan ikke være fram i tid." }),
  };
  if (Object.keys(fields).length > 0) {
    throw new AppError(
      400,
      "invalid_day",
      Object.values(fields).join(" "),
      fields,
    );
  }
  return { name, date };
}

// A member's day belongs to the account. Everyone else sends it as a guest.
async function createEmptyDay(user, slug, body) {
  const values = readDay(body);
  const submissionId = readSubmissionId(body);
  await changeSpace(async (options) => {
    const { transaction } = options;
    const { space, role } = await findSpace(user, slug, options);
    const isMember = can(space.type, role, "emptyDays.submit");
    if (!isMember) {
      await requireGuestAccess(slug, options);
    }
    const userId = isMember ? user.id : null;
    const where = { spaceId: space.id };
    if (userId) {
      const caught = await db.pins.count({
        where: { userId, date: values.date },
        include: { model: db.catchShares, as: "share", where },
        transaction,
      });
      if (caught > 0) {
        throw new AppError(
          409,
          "has_catch",
          "Du har registrert en fangst her den dagen.",
        );
      }
    }
    const existing = await db.emptyDays.findOne({
      where: {
        ...where,
        [Op.or]: [
          { submissionId },
          ...(userId ? [{ userId, date: values.date }] : []),
        ],
      },
      transaction,
    });
    if (!existing) {
      await db.emptyDays.create(
        { ...values, ...where, submissionId, userId },
        { transaction },
      );
    }
  });
}

async function listEmptyDays(user, slug) {
  const { space } = await requireAccess(user, slug, "emptyDays.manage");
  const days = await db.emptyDays.findAll({
    where: { spaceId: space.id },
    order: [
      ["date", "DESC"],
      ["id", "DESC"],
    ],
    limit: MAX_LISTED + 1,
  });
  return {
    days: days.slice(0, MAX_LISTED).map(({ id, name, date, userId }) => ({
      id,
      name,
      date,
      hasAccount: userId !== null,
    })),
    isCut: days.length > MAX_LISTED,
  };
}

async function deleteEmptyDay(user, slug, id) {
  await changeSpace(async (options) => {
    const { transaction } = options;
    const { space } = await requireAccess(
      user,
      slug,
      "emptyDays.manage",
      options,
    );
    const day = await db.emptyDays.findOne({
      where: { id: Number(id) || 0, spaceId: space.id },
      transaction,
    });
    if (!day) {
      throw new AppError(404, "day_not_found", "Fant ikke dagen.");
    }
    await day.destroy({ transaction });
    await record(transaction, "emptyDay.deleted", {
      space,
      actor: user,
      target: day.userId,
      details: { date: day.date },
    });
  });
}

module.exports = { createEmptyDay, deleteEmptyDay, listEmptyDays };
