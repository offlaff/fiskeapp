// Blocking: two people stop seeing each other's catches. Those who approve
// catches in a group or a vald still see everything there, or a block could be
// used to hide from them.
const { Op } = require("sequelize");
const db = require("../db");
const { AppError } = require("./errors");

// The people whose catches are left out of this person's lists. A moderator is
// not affected by others' blocks, only by their own.
async function getHiddenUserIds(user, { isModerator }) {
  if (!user) {
    return [];
  }
  const rows = await db.userBlocks.findAll({
    where: {
      [Op.or]: [
        { blockerId: user.id },
        ...(isModerator ? [] : [{ blockedId: user.id }]),
      ],
    },
  });
  return rows.map((row) =>
    row.blockerId === user.id ? row.blockedId : row.blockerId,
  );
}

async function isBlockedBetween(userId, otherId, transaction) {
  if (!userId || !otherId) {
    return false;
  }
  const count = await db.userBlocks.count({
    where: {
      [Op.or]: [
        { blockerId: userId, blockedId: otherId },
        { blockerId: otherId, blockedId: userId },
      ],
    },
    transaction,
  });
  return count > 0;
}

async function blockUser(user, blockedId, label) {
  if (!blockedId || blockedId === user.id) {
    throw new AppError(400, "cannot_block", "Du kan ikke blokkere denne.");
  }
  await db.userBlocks.findOrCreate({
    where: { blockerId: user.id, blockedId },
    defaults: { label: label?.trim() || null },
  });
}

async function listBlocks(user) {
  const blocks = await db.userBlocks.findAll({
    where: { blockerId: user.id },
    order: [["id", "DESC"]],
  });
  return blocks.map(({ id, label, createdAt }) => ({ id, label, createdAt }));
}

async function removeBlock(user, id) {
  await db.userBlocks.destroy({
    where: { id: Number(id) || 0, blockerId: user.id },
  });
}

module.exports = {
  blockUser,
  getHiddenUserIds,
  isBlockedBetween,
  listBlocks,
  removeBlock,
};
