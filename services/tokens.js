const crypto = require("crypto");

// The random token goes to the user. Only its hash is stored, so a copy of the
// database does not contain working logins or links.
function createToken() {
  const token = crypto.randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

module.exports = { createToken, hashToken };
