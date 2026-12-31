// Every change to where a catch is shown goes through here, with the space
// locked by the caller.
const { Op } = require("sequelize");
const db = require("../db");

// pins.valdId and pins.published are what the previous version of the app
// reads. A hidden position is left out completely, because that version would
// show it, and so is what is hidden after a report. This version never reads
// them to decide who sees a catch.
async function updateLegacyPin(pin, share, space, transaction) {
  const isHidden =
    pin.moderation === "hidden" ||
    (pin.moderation === "photo_hidden" && Boolean(pin.image));
  const isShown = Boolean(
    share && space.valdId && share.location === "exact" && !isHidden,
  );
  await pin.update(
    {
      valdId: isShown ? space.valdId : null,
      published: isShown && share.status === "approved",
    },
    { transaction },
  );
}

async function createShare(pin, space, { status, location }, transaction) {
  const share = await db.catchShares.create(
    { pinId: pin.id, spaceId: space.id, status, location },
    { transaction },
  );
  await updateLegacyPin(pin, share, space, transaction);
  return share;
}

async function updateShare(pin, share, space, values, transaction) {
  await share.update(values, { transaction });
  await updateLegacyPin(pin, share, space, transaction);
}

// Hides a catch or its photo after a report, or shows it again.
async function moderatePin(pin, share, space, values, transaction) {
  await pin.update(values, { transaction });
  await updateLegacyPin(pin, share, space, transaction);
}

async function removeShare(pin, share, space, transaction) {
  await share.destroy({ transaction });
  await updateLegacyPin(pin, null, space, transaction);
}

// When someone leaves or is removed. Their catches leave a group with them. In
// a vald, the approved ones stay in its record. They keep their own either way.
async function endSharesOf(userId, space, transaction) {
  const shares = await db.catchShares.findAll({
    where: {
      spaceId: space.id,
      ...(space.type === "vald" && { status: { [Op.ne]: "approved" } }),
    },
    include: { model: db.pins, where: { userId } },
    transaction,
  });
  for (const share of shares) {
    await removeShare(share.pin, share, space, transaction);
  }
}

// A catch sent in while the previous version was still running has a vald, but
// no share. It turns up in the approval queue.
async function addMissingShares(space) {
  if (!space.valdId) {
    return;
  }
  await db.sequelize.query(
    `INSERT IGNORE INTO catch_shares
      (pinId, spaceId, status, location, createdAt, updatedAt)
    SELECT pins.id, :spaceId, IF(pins.published, 'approved', 'waiting'),
      'exact', pins.createdAt, NOW()
    FROM pins
    LEFT JOIN catch_shares ON catch_shares.pinId = pins.id
    WHERE pins.valdId = :valdId AND catch_shares.id IS NULL`,
    { replacements: { spaceId: space.id, valdId: space.valdId } },
  );
}

module.exports = {
  addMissingShares,
  createShare,
  endSharesOf,
  moderatePin,
  removeShare,
  updateShare,
};
