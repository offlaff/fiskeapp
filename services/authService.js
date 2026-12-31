const bcrypt = require("bcrypt");
const db = require("../db");
const { addMember, addMissingMembership } = require("./spaceService");

const { col, fn, where } = db.sequelize.constructor;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores the rest
// Compared when the account does not exist, so the answer takes as long.
const NO_PASSWORD = bcrypt.hashSync("no such account", 10);

const isText = (value, min) =>
  typeof value === "string" && value.trim().length >= min && value.length <= 255;

function getPasswordError(password) {
  if (typeof password !== "string" || password.length < 8) {
    return "Passordet må være 8 eller mer karakterer";
  }
  if (Buffer.byteLength(password) > MAX_PASSWORD_BYTES) {
    return "Passordet er for langt";
  }
  return null;
}

function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

class AuthService {
  // Accounts made in the new app have no username.
  async validateRegistration(user, { needsUsername = true } = {}) {
    const { fullName, username, email, password } = user ?? {};
    const errors = [];
    if (!isText(fullName, 2)) {
      errors.push("Navn må være lenger enn to karakterer");
    }
    if (needsUsername) {
      if (!isText(username, 3)) {
        errors.push("Brukernavn må være lenger enn 3 karakterer");
      } else if (username.includes("@")) {
        errors.push("Brukernavnet kan ikke inneholde @");
      }
    }
    if (!isText(email, 5) || !EMAIL.test(email.trim())) {
      errors.push("E-posten er ikke gyldig");
    } else if (await db.users.findOne({ where: { email: email.trim() } })) {
      errors.push("E-post er allerede i bruk");
    }
    const passwordError = getPasswordError(password);
    if (passwordError) {
      errors.push(passwordError);
    }
    return { success: errors.length === 0, errors };
  }

  // Creates the account and, when given, the first membership with it.
  async registerUser({ space, ...values }) {
    const password = await hashPassword(values.password);
    return db.sequelize.transaction(async (transaction) => {
      const user = await db.users.create(
        {
          fullName: values.fullName.trim(),
          username: values.username?.trim(),
          email: values.email.trim(),
          phone: isText(values.phone, 1) ? values.phone : undefined,
          password,
          role: "user",
        },
        { transaction },
      );
      if (space) {
        await addMember(user, space, { transaction });
      }
      return user;
    });
  }

  // Finds the account by e-mail address or username. Some old usernames are
  // stored with a space at the end, so those are looked for last.
  async findAccount(identifier) {
    const name = identifier.trim();
    const find = async (column) =>
      (await db.users.findOne({ where: { [column]: name } })) ||
      (await db.users.findOne({
        where: where(fn("TRIM", col(column)), name),
        order: [["id", "ASC"]],
      }));
    // An e-mail address wins over a username that looks like one.
    return (name.includes("@") && (await find("email"))) || find("username");
  }

  // Returns the user, or null if the details are wrong.
  async checkLogin(identifier, password) {
    if (typeof identifier !== "string" || typeof password !== "string") {
      return null;
    }
    const user = await this.findAccount(identifier);
    const isMatch = await bcrypt.compare(
      password,
      user?.password ?? NO_PASSWORD,
    );
    if (!user || !isMatch || user.status !== "active") {
      return null;
    }
    await addMissingMembership(user);
    return user;
  }
}

module.exports = Object.assign(AuthService, { getPasswordError, hashPassword });
