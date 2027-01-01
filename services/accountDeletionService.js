// Deletes an account for good. docs/PRIVACY.md describes what goes and what
// stays, and frontend/src/features/account/PrivacyPage.tsx tells the users.
const bcrypt = require("bcrypt");
const { Op } = require("sequelize");
const db = require("../db");
const { getRank } = require("./accessRules");
const { addMissingShares } = require("./catchShares");
const { AppError } = require("./errors");
const { deletePhoto } = require("./photoService");

// Whether a vald keeps its approved catches, without anything that points to
// the person. With false they are deleted like all the others. Change the
// privacy notice too.
const VALD_KEEPS_CATCHES = true;

const NOTHING_PERSONAL = {
  userId: null,
  name: null,
  baitInfo: null,
  image: null,
  submissionId: null,
  moderationNote: null,
};

const listNames = (spaces) =>
  new Intl.ListFormat("nb", { type: "conjunction" }).format(
    spaces.map((space) => space.name),
  );

// Catches from the previous version of the app have a vald, but no share yet.
async function addSharesOf(user) {
  const pins = await db.pins.findAll({
    where: { userId: user.id, valdId: { [Op.ne]: null } },
    attributes: ["valdId"],
    group: ["valdId"],
  });
  const spaces = await db.spaces.findAll({
    where: { valdId: pins.map((pin) => pin.valdId) },
  });
  for (const space of spaces) {
    await addMissingShares(space);
  }
}

// What deleting the account does to places and catches.
async function planDeletion(user, options = {}) {
  const memberships = await db.memberships.findAll({
    where: { userId: user.id, status: "active" },
    include: { model: db.spaces, where: { status: "active" } },
    ...options,
  });
  const needsLeader = [];
  const emptyGroups = [];
  for (const { space, role } of memberships) {
    const others = await db.memberships.findAll({
      where: {
        spaceId: space.id,
        status: "active",
        userId: { [Op.ne]: user.id },
      },
      attributes: ["role"],
      ...options,
    });
    const isLeader = getRank(role) >= getRank("admin");
    if (space.type === "group" && others.length === 0) {
      emptyGroups.push(space);
    } else if (
      isLeader &&
      !others.some((other) => getRank(other.role) >= getRank(role))
    ) {
      needsLeader.push(space);
    }
  }

  const pins = await db.pins.findAll({
    where: { userId: user.id },
    include: [
      {
        model: db.catchShares,
        as: "share",
        include: { model: db.spaces },
      },
      { model: db.catchPhotos, as: "photo" },
    ],
    ...options,
  });
  const isKept = ({ share }) =>
    VALD_KEEPS_CATCHES &&
    share?.status === "approved" &&
    share.space.type === "vald";
  return {
    needsLeader,
    emptyGroups,
    kept: pins.filter(isKept),
    deleted: pins.filter((pin) => !isKept(pin)),
  };
}

// Shown before the person confirms.
async function previewDeletion(user) {
  await addSharesOf(user);
  const plan = await planDeletion(user);
  const describe = ({ slug, name, type }) => ({ slug, name, type });
  return {
    needsLeader: plan.needsLeader.map(describe),
    emptyGroups: plan.emptyGroups.map(describe),
    deletedCatches: plan.deleted.length,
    keptCatches: plan.kept.length,
  };
}

// Locks everything that can give the person a new role or a new catch while the
// account is being deleted.
async function lockAccount(user, options) {
  const memberships = await db.memberships.findAll({
    where: { userId: user.id },
    attributes: ["spaceId"],
    transaction: options.transaction,
  });
  await db.spaces.findAll({
    where: { id: memberships.map((row) => row.spaceId) },
    order: [["id", "ASC"]],
    ...options,
  });
  const locked = await db.users.findByPk(user.id, options);
  if (!locked) {
    throw new AppError(404, "account_not_found", "Kontoen er allerede slettet.");
  }
}

// An old photo can be on more than one catch, so one that somebody else's catch
// shows is left alone.
async function getPhotosToRemove(user, pins, transaction) {
  const images = [...new Set(pins.map((pin) => pin.image).filter(Boolean))];
  const others = await db.pins.findAll({
    where: {
      image: images,
      [Op.or]: [{ userId: null }, { userId: { [Op.ne]: user.id } }],
    },
    attributes: ["image"],
    transaction,
  });
  const inUse = new Set(others.map((pin) => pin.image));
  return [
    ...pins.flatMap((pin) => (pin.photo ? [pin.photo.storageId] : [])),
    ...images.filter((image) => !inUse.has(image)),
  ];
}

// Does not ask for the password. The website uses deleteOwnAccount.
async function deleteAccount(user) {
  await addSharesOf(user);
  const result = await db.sequelize.transaction(async (transaction) => {
    const options = { transaction, lock: transaction.LOCK.UPDATE };
    await lockAccount(user, options);
    const plan = await planDeletion(user, options);
    if (plan.needsLeader.length > 0) {
      throw new AppError(
        409,
        "last_leader",
        `Gi rollen din i ${listNames(plan.needsLeader)} til noen andre først.`,
      );
    }

    const pins = [...plan.kept, ...plan.deleted];
    const sources = await getPhotosToRemove(user, pins, transaction);
    await db.photoRemovals.bulkCreate(
      sources.map((source) => ({ source })),
      { transaction },
    );
    const ids = (rows) => rows.map((row) => row.id);
    await db.catchPhotos.destroy({ where: { pinId: ids(pins) }, transaction });
    await db.pins.destroy({ where: { id: ids(plan.deleted) }, transaction });
    await db.pins.update(NOTHING_PERSONAL, {
      where: { id: ids(plan.kept) },
      transaction,
    });
    const hidden = plan.kept.filter((pin) => pin.share.location === "hidden");
    await db.pins.update(
      { latitude: null, longitude: null },
      { where: { id: ids(hidden) }, transaction },
    );
    await db.catchShares.update(
      { reviewNote: null },
      { where: { pinId: ids(plan.kept) }, transaction },
    );
    // The vald keeps how much was fished, not by whom.
    const ownDays = { where: { userId: user.id }, transaction };
    if (VALD_KEEPS_CATCHES) {
      await db.emptyDays.update({ name: null, submissionId: null }, ownDays);
    } else {
      await db.emptyDays.destroy(ownDays);
    }
    await db.spaces.destroy({
      where: { id: ids(plan.emptyGroups) },
      transaction,
    });
    // Memberships, logins and links in e-mails go with the account, and the log
    // forgets who it was. The number is kept so that the deletion can be
    // repeated if an older backup is restored.
    await db.users.destroy({ where: { id: user.id }, transaction });
    await db.auditLog.create(
      {
        action: "account.deleted",
        details: {
          userId: user.id,
          deletedCatches: plan.deleted.length,
          keptCatches: plan.kept.length,
        },
      },
      { transaction },
    );
    return {
      deletedCatches: plan.deleted.length,
      keptCatches: plan.kept.length,
    };
  });
  await removePendingPhotos();
  return result;
}

async function deleteOwnAccount(user, password) {
  const isRight = await bcrypt.compare(
    String(password ?? ""),
    user.password ?? "",
  );
  if (!isRight) {
    throw new AppError(400, "wrong_password", "Passordet stemmer ikke.");
  }
  await deleteAccount(user);
}

// Runs after a deletion and when the server starts. What cannot be removed now
// stays in the list for the next time.
async function removePendingPhotos() {
  let failed = 0;
  try {
    const rows = await db.photoRemovals.findAll({ order: [["id", "ASC"]] });
    for (const row of rows) {
      try {
        await deletePhoto(row.source);
        await row.destroy();
      } catch {
        failed++;
      }
    }
  } catch (error) {
    console.error("Photos of deleted accounts:", error.message);
    return;
  }
  if (failed > 0) {
    console.error(
      `${failed} photos of deleted accounts are not removed yet. See docs/PRIVACY.md.`,
    );
  }
}

module.exports = {
  deleteAccount,
  deleteOwnAccount,
  previewDeletion,
  removePendingPhotos,
};
