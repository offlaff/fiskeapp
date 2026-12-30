// E-mail verification and passwords.
const bcrypt = require("bcrypt");
const { Op } = require("sequelize");
const db = require("../db");
const { getPasswordError, hashPassword } = require("./authService");
const { AppError } = require("./errors");
const { canSendMail, sendMail } = require("./mailer");
const { endAllSessions } = require("./sessionService");
const { createToken, hashToken } = require("./tokens");

const HOUR_MS = 60 * 60 * 1000;
const MESSAGES = {
  verify_email: {
    hours: 48,
    path: "/app/bekreft",
    subject: "Bekreft e-postadressen din",
    text: "Trykk på lenken for å bekrefte e-postadressen din hos Der tok an. Den virker i to døgn.",
  },
  reset_password: {
    hours: 1,
    path: "/app/nytt-passord",
    subject: "Lag nytt passord",
    text: "Trykk på lenken for å lage nytt passord hos Der tok an. Den virker i én time. Har du ikke bedt om dette, kan du se bort fra meldingen.",
  },
};

function requireMail() {
  if (!canSendMail()) {
    throw new AppError(
      503,
      "mail_unavailable",
      "Vi kan ikke sende e-post ennå.",
    );
  }
}

// The address comes from a setting, never from the request, because a request
// can claim to be for any host.
function getAppUrl() {
  const url = process.env.APP_URL;
  if (!url && process.env.NODE_ENV === "production") {
    throw new Error("Set APP_URL to the address of this site.");
  }
  return url || "http://localhost:5173";
}

async function sendLink(user, purpose) {
  const { hours, path, subject, text } = MESSAGES[purpose];
  const { token, tokenHash } = createToken();
  await db.accountTokens.destroy({ where: { userId: user.id, purpose } });
  await db.accountTokens.create({
    userId: user.id,
    purpose,
    tokenHash,
    expiresAt: new Date(Date.now() + hours * HOUR_MS),
  });
  // After the #, so the token is not sent to the server or to other sites.
  const link = new URL(`${path}#${token}`, getAppUrl());
  await sendMail({ to: user.email, subject, text: `${text}\n\n${link}` });
}

// Uses up a link and returns its user's id. Deleting the row decides who gets
// to use it, so it works once.
async function useLink(token, purpose, transaction) {
  const where = {
    tokenHash: hashToken(token),
    purpose,
    expiresAt: { [Op.gt]: new Date() },
  };
  const row = await db.accountTokens.findOne({ where, transaction });
  const deleted =
    row && (await db.accountTokens.destroy({ where, transaction }));
  if (!deleted) {
    throw new AppError(400, "link_invalid", "Lenken virker ikke lenger.");
  }
  return row.userId;
}

async function sendVerification(user) {
  requireMail();
  if (!user.emailVerifiedAt) {
    await sendLink(user, "verify_email");
  }
}

function verifyEmail(token) {
  return db.sequelize.transaction(async (transaction) => {
    const id = await useLink(token, "verify_email", transaction);
    await db.users.update(
      { emailVerifiedAt: new Date() },
      { where: { id }, transaction },
    );
  });
}

// Does not wait, and does not tell whether the address has an account.
function requestPasswordReset(email) {
  requireMail();
  db.users
    .findOne({
      where: { email: String(email ?? "").trim(), status: "active" },
    })
    .then((user) => user && sendLink(user, "reset_password"))
    .catch((error) => console.error("Reset e-mail failed:", error.message));
}

function requireValidPassword(password) {
  const error = getPasswordError(password);
  if (error) {
    throw new AppError(400, "invalid_password", error);
  }
}

async function setPassword(id, password, values, transaction) {
  await db.users.update(
    { ...values, password: await hashPassword(password) },
    { where: { id }, transaction },
  );
  await db.accountTokens.destroy({
    where: { userId: id, purpose: "reset_password" },
    transaction,
  });
  await endAllSessions(id, transaction);
}

function resetPassword(token, password) {
  requireValidPassword(password);
  return db.sequelize.transaction(async (transaction) => {
    const id = await useLink(token, "reset_password", transaction);
    // The link arrived at the address, so the address is verified too.
    await setPassword(id, password, { emailVerifiedAt: new Date() }, transaction);
  });
}

// Logs out every device, including this one.
async function changePassword(user, currentPassword, newPassword) {
  const isRight = await bcrypt.compare(
    String(currentPassword ?? ""),
    user.password,
  );
  if (!isRight) {
    throw new AppError(
      400,
      "wrong_password",
      "Passordet du har nå, stemmer ikke.",
    );
  }
  requireValidPassword(newPassword);
  await db.sequelize.transaction((transaction) =>
    setPassword(user.id, newPassword, {}, transaction),
  );
}

module.exports = {
  changePassword,
  requestPasswordReset,
  resetPassword,
  sendVerification,
  verifyEmail,
};
