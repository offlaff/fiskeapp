// Catches in groups and valds, and each person's own. Who may see or do what is
// decided in describeAccess, from the table in accessRules.js.
//
// A catch is in at most one space for now, so its number is enough to know
// which space's rules apply. Sharing with several needs the space as well.
const { Op, UniqueConstraintError } = require("sequelize");
const db = require("../db");
const { can } = require("./accessRules");
const { getHiddenUserIds, isBlockedBetween } = require("./blockService");
const { getText, readCatch } = require("./catchInput");
const {
  addMissingShares,
  createShare,
  removeShare,
  updateShare,
} = require("./catchShares");
const { AppError } = require("./errors");
const photos = require("./photoService");
const {
  changeSpace,
  findSpace,
  record,
  requireAccess,
} = require("./spaceService");

const { listCommonSpecies, listSpecies } = require("./speciesService");

const MAX_LISTED = 1000;
const MAX_NOTE = 500;

// The same answer for a catch the viewer may not see and one that never was.
const notFound = () =>
  new AppError(404, "catch_not_found", "Fant ikke fangsten.");
const forbidden = () =>
  new AppError(403, "forbidden", "Du har ikke tilgang til dette.");
const changedMeanwhile = () =>
  new AppError(
    409,
    "catch_changed",
    "Fangsten er endret siden du åpnet den. Last siden på nytt.",
  );

const SHARE = {
  model: db.catchShares,
  as: "share",
  include: { model: db.spaces },
};
// A catch that nothing is hidden about.
const SHOWN = { moderation: "visible", moderationNote: null };
const DETAILS = [
  { model: db.species, as: "species", attributes: ["name"] },
  { model: db.catchPhotos, as: "photo", attributes: ["id", "storageId"] },
];

const IS_NOT_HIDDEN = { moderation: { [Op.ne]: "hidden" } };

// Sent without an account. Others without an owner are old, or their owner has
// deleted the account, and those have no submissionId.
const isFromGuest = (pin) => pin.userId === null && pin.submissionId !== null;

function describeAccess(pin, user, role) {
  const share = pin.share;
  const space = share?.space;
  const isOwner = Boolean(user) && pin.userId === user.id;
  const may = (action) =>
    space?.status === "active" && can(space.type, role, action);
  const isOpen =
    space?.status === "active" && space.type === "vald" && space.publicCatches;
  const isHidden = pin.moderation === "hidden";
  const canReview =
    may("catches.approve") && space.needsApproval && !isHidden;
  return {
    isOwner,
    isModerator: may("catches.approve"),
    canView:
      isOwner ||
      (!isHidden &&
        (may("catches.approve") ||
          (share?.status === "approved" && (may("catches.view") || isOpen)))),
    canViewPhoto: isOwner || pin.moderation === "visible",
    canViewLocation:
      isOwner ||
      share?.location === "exact" ||
      may("catches.viewHiddenLocation"),
    // Someone who has left cannot change what the vald has in its record.
    canEdit: (isOwner && (!share || may("catches.submit"))) || may("catches.correct"),
    canDelete: isOwner,
    canRemove: !isOwner && may("catches.remove"),
    canReview,
    // Nobody can correct a catch that has no owner.
    canReturn: canReview && pin.userId !== null,
    canFollowReview: isOwner || canReview,
    canReport: Boolean(user) && !isOwner,
    canBlock: Boolean(user) && !isOwner && pin.userId !== null,
  };
}

function getPhotoPath(pin) {
  if (pin.photo) {
    return `/api/v1/catches/${pin.id}/photo?v=${pin.photo.id}`;
  }
  if (photos.getOldPhotoUrl(pin.image)) {
    return `/api/v1/catches/${pin.id}/photo?v=0`;
  }
  // The oldest photos are files on this site.
  return pin.image?.startsWith("/images/") ? pin.image : null;
}

function getLocation(pin) {
  if (pin.latitude === null || pin.longitude === null) {
    return "none";
  }
  return pin.share?.location ?? "hidden";
}

// Everything the viewer gets to know about a catch. Nothing else is sent.
function describeCatch(pin, user, role) {
  const access = describeAccess(pin, user, role);
  const location = getLocation(pin);
  const space = pin.share?.space;
  return {
    id: pin.id,
    name: pin.name?.trim() ?? null, // Old names may end with a space.
    speciesId: pin.speciesId,
    speciesName: pin.species?.name ?? null,
    weight: pin.weight,
    length: pin.length,
    date: pin.date,
    bait: pin.bait,
    baitInfo: pin.baitInfo || null,
    sex: pin.sex,
    origin: pin.origin,
    released: pin.released,
    location,
    position:
      location !== "none" && access.canViewLocation
        ? { latitude: pin.latitude, longitude: pin.longitude }
        : null,
    photo: access.canViewPhoto ? getPhotoPath(pin) : null,
    space: space
      ? { slug: space.slug, name: space.name, type: space.type }
      : null,
    status: pin.share?.status ?? null,
    isMine: access.isOwner,
    can: {
      edit: access.canEdit,
      delete: access.canDelete,
      remove: access.canRemove,
      review: access.canReview,
      return: access.canReturn,
      report: access.canReport,
      block: access.canBlock,
    },
    ...(access.isOwner &&
      pin.moderation !== "visible" && {
        moderation: pin.moderation,
        moderationNote: pin.moderationNote,
      }),
    ...(access.isModerator && { isFromGuest: isFromGuest(pin) }),
    ...(pin.share &&
      access.canFollowReview && {
        revision: pin.share.revision,
        reviewNote: pin.share.reviewNote,
      }),
  };
}

async function getRole(user, space, transaction) {
  if (!user || !space) {
    return null;
  }
  const membership = await db.memberships.findOne({
    where: { userId: user.id, spaceId: space.id, status: "active" },
    transaction,
  });
  return membership?.role ?? null;
}

async function findCatch(user, id, transaction) {
  const pin = await db.pins.findOne({
    where: { id: Number(id) || 0 },
    include: [...DETAILS, SHARE],
    transaction,
  });
  const role = pin && (await getRole(user, pin.share?.space, transaction));
  const access = pin && describeAccess(pin, user, role);
  if (!access?.canView) {
    throw notFound();
  }
  if (
    !access.isOwner &&
    !access.isModerator &&
    (await isBlockedBetween(user?.id, pin.userId, transaction))
  ) {
    throw notFound();
  }
  return { pin, role, access };
}

// Finds the catch again with its space locked, so that nobody can leave, be
// removed or approve it halfway through a change.
async function changeCatch(user, id, callback) {
  const { pin } = await findCatch(user, id);
  const spaceId = pin.share?.spaceId ?? null;
  return changeSpace(async ({ transaction, lock }) => {
    if (spaceId) {
      await db.spaces.findByPk(spaceId, { transaction, lock });
    }
    await db.pins.findByPk(pin.id, { transaction, lock });
    const found = await findCatch(user, id, transaction);
    if ((found.pin.share?.spaceId ?? null) !== spaceId) {
      throw changedMeanwhile();
    }
    return callback({ ...found, space: found.pin.share?.space, transaction });
  });
}

async function getCatch(user, id) {
  const { pin, role } = await findCatch(user, id);
  return describeCatch(pin, user, role);
}

function escapeLike(text) {
  return text.replace(/[\\%_]/g, "\\$&");
}

function getFilter({ year, speciesId, bait, search }) {
  const where = {};
  if (/^\d{4}$/.test(year ?? "")) {
    where.date = { [Op.between]: [`${year}-01-01`, `${year}-12-31`] };
  }
  if (/^\d{1,9}$/.test(speciesId ?? "")) {
    where.speciesId = Number(speciesId);
  }
  if (getText(bait)) {
    where.bait = bait === "other" ? null : getText(bait);
  }
  if (getText(search)) {
    const pattern = { [Op.like]: `%${escapeLike(getText(search).slice(0, 100))}%` };
    where[Op.or] = [{ name: pattern }, { baitInfo: pattern }];
  }
  return where;
}

// Finds a space where the viewer may see the approved catches.
async function findOpenSpace(user, slug) {
  const found = await findSpace(user, slug);
  const { space, role } = found;
  const isOpen = space.type === "vald" && space.publicCatches;
  if (!can(space.type, role, "catches.view") && !isOpen) {
    throw forbidden();
  }
  return found;
}

// The catches this person may see in a space: the approved ones, and their own
// whatever their status. Not the ones hidden after a report or by a block. The
// filters never look at where a catch was taken.
async function listCatches(user, slug, query) {
  const { space, role } = await findOpenSpace(user, slug);
  const share = {
    ...SHARE,
    where: { spaceId: space.id },
  };
  const blockedIds = await getHiddenUserIds(user, {
    isModerator: can(space.type, role, "catches.approve"),
  });
  const isVisible = {
    [Op.or]: [
      {
        "$share.status$": "approved",
        ...IS_NOT_HIDDEN,
        // Old catches may have no owner, and NOT IN would leave them out.
        ...(blockedIds.length > 0 && {
          userId: { [Op.or]: [null, { [Op.notIn]: blockedIds }] },
        }),
      },
      ...(user ? [{ userId: user.id }] : []),
    ],
  };
  const [pins, seasons, species] = await Promise.all([
    db.pins.findAll({
      where: { [Op.and]: [isVisible, getFilter(query)] },
      include: [...DETAILS, share],
      order: [
        ["date", "DESC"],
        ["id", "DESC"],
      ],
      limit: MAX_LISTED + 1,
      subQuery: false,
    }),
    db.pins.findAll({
      where: isVisible,
      include: { ...share, include: [], attributes: [] },
      attributes: [[db.sequelize.fn("YEAR", db.sequelize.col("date")), "year"]],
      group: ["year"],
      raw: true,
    }),
    db.pins.findAll({
      where: isVisible,
      include: [
        { ...share, include: [], attributes: [] },
        { model: db.species, as: "species", attributes: [], required: true },
      ],
      attributes: ["speciesId", [db.sequelize.col("species.name"), "name"]],
      group: ["speciesId", "species.name"],
      raw: true,
    }),
  ]);
  return {
    catches: pins
      .slice(0, MAX_LISTED)
      .map((pin) => describeCatch(pin, user, role)),
    isCut: pins.length > MAX_LISTED,
    years: seasons
      .map((row) => row.year)
      .filter(Boolean)
      .sort((a, b) => b - a),
    species: species
      .map((row) => ({ id: row.speciesId, name: row.name }))
      .sort((a, b) => a.name.localeCompare(b.name, "nb")),
  };
}

async function listOwnCatches(user) {
  const pins = await db.pins.findAll({
    where: { userId: user.id },
    include: [...DETAILS, SHARE],
    order: [
      ["date", "DESC"],
      ["id", "DESC"],
    ],
  });
  const memberships = await db.memberships.findAll({
    where: { userId: user.id, status: "active" },
  });
  const roles = new Map(memberships.map((row) => [row.spaceId, row.role]));
  return pins.map((pin) =>
    describeCatch(pin, user, roles.get(pin.share?.spaceId) ?? null),
  );
}

// Catches sent back to this person that they can still correct. They cannot in a
// place they have left.
async function countReturned(user) {
  const memberships = await db.memberships.findAll({
    where: { userId: user.id, status: "active" },
    include: { model: db.spaces, where: { status: "active" }, attributes: [] },
    attributes: ["spaceId"],
  });
  return db.pins.count({
    where: { userId: user.id },
    include: {
      model: db.catchShares,
      as: "share",
      where: {
        status: "returned",
        spaceId: memberships.map((row) => row.spaceId),
      },
    },
  });
}

async function listWaiting(user, slug) {
  const { space, role } = await requireAccess(user, slug, "catches.approve");
  await addMissingShares(space);
  const pins = await db.pins.findAll({
    where: IS_NOT_HIDDEN,
    include: [
      ...DETAILS,
      { ...SHARE, where: { spaceId: space.id, status: "waiting" } },
    ],
    order: [["id", "ASC"]],
  });
  return pins.map((pin) => describeCatch(pin, user, role));
}

// A catch may keep the species it has, also after the vald has removed it from
// its list.
async function readInput(body, space, pin) {
  const species = await (space ? listSpecies(space) : listCommonSpecies());
  const ids = species.map((row) => row.id);
  return readCatch(body, pin?.speciesId ? [...ids, pin.speciesId] : ids, {
    needsName: pin?.name !== null,
  });
}

// A photo is saved before the catch, because it is slow. If the catch then
// cannot be saved, the photo is removed again.
async function withPhoto(file, callback) {
  const storageId = file && (await photos.savePhoto(file.buffer));
  try {
    return await callback(storageId);
  } catch (error) {
    await photos.removePhoto(storageId);
    throw error;
  }
}

function findSubmission(user, submissionId, transaction) {
  return db.pins.findOne({
    where: { userId: user.id, submissionId },
    include: [...DETAILS, SHARE],
    transaction,
  });
}

const isSameCatch = (pin, { values, location }, hasPhoto) =>
  Object.entries(values).every(([key, value]) => pin[key] === value) &&
  pin.share.location === location &&
  Boolean(pin.photo) === hasPhoto;

function readSubmissionId(body) {
  const submissionId = getText(body.submissionId);
  if (!/^[0-9a-f]{32}$/.test(submissionId)) {
    throw new AppError(400, "invalid_catch", "Skjemaet mangler et nummer.");
  }
  return submissionId;
}

// The phone sends again when it did not get an answer. If the first attempt was
// saved after all, this brings it up to date instead of adding another.
async function repeatSubmission(user, pin, slug, input, body, file) {
  if (pin.share?.space.slug !== slug) {
    const place = pin.share?.space.name;
    throw new AppError(
      409,
      "already_saved",
      place
        ? `Fangsten er allerede lagret i ${place}. Du finner den under Mine fangster.`
        : "Fangsten er allerede lagret. Du finner den under Mine fangster.",
    );
  }
  return isSameCatch(pin, input, Boolean(file))
    ? getCatch(user, pin.id)
    : updateCatch(user, pin.id, body, file);
}

async function createCatch(user, slug, body, file) {
  const { space } = await requireAccess(user, slug, "catches.submit");
  const submissionId = readSubmissionId(body);
  const earlier = await findSubmission(user, submissionId);
  const input = await readInput(body, space, earlier);
  if (earlier) {
    return repeatSubmission(user, earlier, slug, input, body, file);
  }

  try {
    const id = await withPhoto(file, (storageId) =>
      changeSpace(async (options) => {
        const { transaction } = options;
        const { space } = await requireAccess(
          user,
          slug,
          "catches.submit",
          options,
        );
        const pin = await db.pins.create(
          { ...input.values, submissionId, userId: user.id, published: false },
          { transaction },
        );
        await createShare(
          pin,
          space,
          {
            status: space.needsApproval ? "waiting" : "approved",
            location: input.location,
          },
          transaction,
        );
        if (storageId) {
          await db.catchPhotos.create(
            { pinId: pin.id, storageId },
            { transaction },
          );
        }
        // The day gave something after all.
        await db.emptyDays.destroy({
          where: { spaceId: space.id, userId: user.id, date: pin.date },
          transaction,
        });
        return pin.id;
      }),
    );
    return await getCatch(user, id);
  } catch (error) {
    // The same form arrived twice at the same time, and the other one won.
    const winner =
      error instanceof UniqueConstraintError &&
      (await findSubmission(user, submissionId));
    if (!winner) {
      throw error;
    }
    return repeatSubmission(user, winner, slug, input, body, file);
  }
}

function getStatusAfterEdit({ share, space, access, role }) {
  const isApprover = can(space.type, role, "catches.approve");
  if (!access.isOwner) {
    return share.status; // A correction changes nothing about the approval.
  }
  if (!space.needsApproval) {
    return "approved";
  }
  return isApprover && share.status === "approved" ? "approved" : "waiting";
}

function requireRevision(share, revision) {
  if (share && share.revision !== Number(revision)) {
    throw changedMeanwhile();
  }
}

async function updateCatch(user, id, body, file) {
  const { pin: current, access } = await findCatch(user, id);
  if (!access.canEdit) {
    throw forbidden();
  }
  const input = await readInput(body, current.share?.space, current);
  const isResent = getText(body.submissionId) !== "";
  const removesPhoto = body.removePhoto === "true";

  const old = await withPhoto(file, (storageId) =>
    changeCatch(user, id, async (found) => {
      const { pin, space, role, access, transaction } = found;
      if (!access.canEdit) {
        throw forbidden();
      }
      if (!isResent) {
        requireRevision(pin.share, body.revision);
      }
      const replacesPhoto = Boolean(storageId) || removesPhoto;
      const oldPhoto = replacesPhoto ? pin.photo : null;
      await pin.update(
        {
          ...input.values,
          ...(replacesPhoto && { image: null }),
          // Only the photo was the problem, and it is gone.
          ...(replacesPhoto && pin.moderation === "photo_hidden" && SHOWN),
        },
        { transaction },
      );
      if (pin.share) {
        await updateShare(
          pin,
          pin.share,
          space,
          {
            revision: pin.share.revision + 1,
            status: getStatusAfterEdit({
              share: pin.share,
              space,
              access,
              role,
            }),
            // Only the person who registered it decides whether it is shown.
            ...(access.isOwner && {
              location: input.location,
              reviewNote: null,
            }),
          },
          transaction,
        );
      }
      await oldPhoto?.destroy({ transaction });
      if (storageId) {
        await db.catchPhotos.create({ pinId: pin.id, storageId }, { transaction });
      }
      if (!access.isOwner) {
        await record(transaction, "catch.corrected", {
          space,
          actor: user,
          target: pin.userId,
          details: { catchId: pin.id },
        });
      }
      return oldPhoto?.storageId;
    }),
  );
  await photos.removePhoto(old);
  return getCatch(user, id);
}

async function deleteCatch(user, id) {
  const storageId = await changeCatch(
    user,
    id,
    async ({ pin, space, access, transaction }) => {
      if (!access.canDelete) {
        throw forbidden();
      }
      await pin.destroy({ transaction });
      if (space) {
        await record(transaction, "catch.deleted", {
          space,
          actor: user,
          target: user.id,
          details: { catchId: pin.id },
        });
      }
      return pin.photo?.storageId;
    },
  );
  await photos.removePhoto(storageId);
}

// Takes someone else's catch out of the space. They still have it themselves.
// Nobody has one that was sent without an account, so that is deleted.
async function takeOut(pin, space, transaction) {
  if (!isFromGuest(pin)) {
    await removeShare(pin, pin.share, space, transaction);
    return undefined;
  }
  await pin.destroy({ transaction });
  return pin.photo?.storageId;
}

async function removeCatch(user, id) {
  const unused = await changeCatch(user, id, async (found) => {
    const { pin, space, access, transaction } = found;
    if (!access.canRemove) {
      throw forbidden();
    }
    const storageId = await takeOut(pin, space, transaction);
    await record(transaction, "catch.removed", {
      space,
      actor: user,
      target: pin.userId,
      details: { catchId: pin.id },
    });
    return storageId;
  });
  await photos.removePhoto(unused);
}

async function reviewCatch(user, id, { status, revision, note }) {
  const text = getText(note);
  if (
    !["approved", "returned", "rejected"].includes(status) ||
    text.length > MAX_NOTE
  ) {
    throw new AppError(400, "invalid_review", "Svaret er ugyldig.");
  }
  const unused = await changeCatch(user, id, async (found) => {
    const { pin, space, access, transaction } = found;
    if (!access.canReview || (status === "returned" && !access.canReturn)) {
      throw forbidden();
    }
    requireRevision(pin.share, revision);
    let storageId;
    if (status === "rejected" && isFromGuest(pin)) {
      storageId = await takeOut(pin, space, transaction);
    } else {
      await updateShare(
        pin,
        pin.share,
        space,
        { status, reviewNote: status === "approved" ? null : text || null },
        transaction,
      );
    }
    await record(transaction, "catch.reviewed", {
      space,
      actor: user,
      target: pin.userId,
      details: { catchId: pin.id, status },
    });
    return storageId;
  });
  await photos.removePhoto(unused);
}

// Returns a tag that changes with the photo, and a function that fetches it.
async function getPhoto(user, id, isSmall) {
  const { pin, access } = await findCatch(user, id);
  if (!access.canViewPhoto) {
    throw notFound();
  }
  return describePhoto(pin, isSmall);
}

function describePhoto(pin, isSmall) {
  if (!pin.photo && !photos.getOldPhotoUrl(pin.image)) {
    throw notFound();
  }
  const { storageId } = pin.photo ?? {};
  return {
    tag: `"${pin.id}-${pin.photo?.id ?? 0}${isSmall ? "-small" : ""}"`,
    read: () => photos.readPhoto({ storageId, image: pin.image }, isSmall),
  };
}

module.exports = {
  DETAILS,
  IS_NOT_HIDDEN,
  SHARE,
  SHOWN,
  countReturned,
  createCatch,
  deleteCatch,
  describeCatch,
  describePhoto,
  findCatch,
  findOpenSpace,
  getCatch,
  getFilter,
  getPhoto,
  getPhotoPath,
  isSameCatch,
  listCatches,
  listOwnCatches,
  listWaiting,
  readInput,
  readSubmissionId,
  removeCatch,
  reviewCatch,
  updateCatch,
  withPhoto,
};
