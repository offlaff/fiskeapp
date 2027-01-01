// What an angler can send to a vald without an account, from the sign by the
// river. Nobody can check who sent it, so a catch always waits for approval,
// and only the one who sent it knows its submissionId.
const db = require("../db");
const { canGuestsReport } = require("./accessRules");
const { createShare, updateShare } = require("./catchShares");
const {
  DETAILS,
  SHARE,
  isSameCatch,
  readInput,
  readSubmissionId,
  withPhoto,
} = require("./catchService");
const { AppError } = require("./errors");
const photos = require("./photoService");
const { changeSpace, findSpace } = require("./spaceService");

async function requireGuestAccess(slug, options) {
  const { space } = await findSpace(null, slug, options);
  if (!canGuestsReport(space)) {
    throw new AppError(
      403,
      "account_needed",
      "Her må du ha konto for å registrere.",
    );
  }
  return space;
}

function findGuestCatch(submissionId, transaction) {
  return db.pins.findOne({
    where: { userId: null, submissionId },
    include: [...DETAILS, SHARE],
    transaction,
  });
}

// The phone sends again when it got no answer, maybe after the angler changed
// something. Returns true when everything is already saved.
function isAlreadySaved(pin, space, input, hasPhoto) {
  if (pin.share?.spaceId !== space.id) {
    throw new AppError(
      409,
      "already_saved",
      "Fangsten er allerede sendt til et annet vald.",
    );
  }
  if (isSameCatch(pin, input, hasPhoto)) {
    return true;
  }
  if (pin.share.status !== "waiting") {
    throw new AppError(
      409,
      "already_reviewed",
      `${space.name} har allerede godkjent fangsten. Ta kontakt med valdet for å rette den.`,
    );
  }
  return false;
}

async function createGuestCatch(slug, body, file) {
  const space = await requireGuestAccess(slug);
  const submissionId = readSubmissionId(body);
  const input = await readInput(body, space);
  const hasPhoto = Boolean(file);
  const earlier = await findGuestCatch(submissionId);
  if (earlier && isAlreadySaved(earlier, space, input, hasPhoto)) {
    return; // Before the photo is uploaded again.
  }

  const unused = await withPhoto(file, (storageId) =>
    changeSpace(async (options) => {
      const { transaction } = options;
      // The lock makes two equal forms wait for each other. The unique key
      // cannot stop the second one, because a catch without an account has no
      // userId.
      const locked = await requireGuestAccess(slug, options);
      const existing = await findGuestCatch(submissionId, transaction);
      if (existing && isAlreadySaved(existing, locked, input, hasPhoto)) {
        return storageId;
      }
      const oldPhoto = existing?.photo;
      let pin = existing;
      if (pin) {
        await pin.update(input.values, { transaction });
        await updateShare(
          pin,
          pin.share,
          locked,
          { revision: pin.share.revision + 1, location: input.location },
          transaction,
        );
        await oldPhoto?.destroy({ transaction });
      } else {
        pin = await db.pins.create(
          { ...input.values, submissionId, userId: null, published: false },
          { transaction },
        );
        await createShare(
          pin,
          locked,
          { status: "waiting", location: input.location },
          transaction,
        );
      }
      if (storageId) {
        await db.catchPhotos.create({ pinId: pin.id, storageId }, { transaction });
      }
      return oldPhoto?.storageId;
    }),
  );
  await photos.removePhoto(unused);
}

module.exports = { createGuestCatch, requireGuestAccess };
