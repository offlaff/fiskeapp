const { Op } = require("sequelize");
const db = require("../db");
const { createToken, hashToken } = require("./tokens");

const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

async function createSession(userId) {
  const { token, tokenHash } = createToken();
  await db.sessions.destroy({
    where: { userId, expiresAt: { [Op.lte]: new Date() } },
  });
  await db.sessions.create({
    userId,
    tokenHash,
    expiresAt: new Date(Date.now() + SESSION_MS),
  });
  return token;
}

// The user behind a login, or null if it is unknown, expired or suspended.
async function getSessionUser(token) {
  if (!token) {
    return null;
  }
  const session = await db.sessions.findOne({
    where: { tokenHash: hashToken(token), expiresAt: { [Op.gt]: new Date() } },
    include: { model: db.users, where: { status: "active" } },
  });
  return session?.user ?? null;
}

async function endSession(token) {
  if (token) {
    await db.sessions.destroy({ where: { tokenHash: hashToken(token) } });
  }
}

async function endAllSessions(userId, transaction) {
  await db.sessions.destroy({ where: { userId }, transaction });
}

module.exports = {
  SESSION_MS,
  createSession,
  endAllSessions,
  endSession,
  getSessionUser,
};
