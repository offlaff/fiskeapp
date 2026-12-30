const { can } = require("../services/accessRules");
const { SESSION_MS, getSessionUser } = require("../services/sessionService");
const { getRoleInVald } = require("../services/spaceService");

const COOKIE = "token";

function getToken(req) {
  return req.cookies?.[COOKIE];
}

function setSessionCookie(res, token) {
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MS,
  });
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE);
}

// For the /s/:site pages, after getValdFromParam. Looks up the person's role in
// this vald on every request, so a removed member loses access at once.
function requireInVald(action) {
  return async function (req, res, next) {
    const token = getToken(req);
    if (!token) {
      return res.status(401).json({ message: "Missing token" });
    }

    const user = await getSessionUser(token);
    if (!user) {
      return res.status(403).json({ message: "Invalid token" });
    }

    const role = await getRoleInVald(user.id, req.valdId);
    if (!role) {
      return res.status(403).json({ message: "Wrong fishing area" });
    }
    if (!can("vald", role, action)) {
      return res.status(403).json({ message: "Admin access required" });
    }

    req.user = user;
    req.can = (otherAction) => can("vald", role, otherAction);
    return next();
  };
}

const isAuth = requireInVald("catches.submit");
const isAdmin = requireInVald("catches.approve");

module.exports = {
  clearSessionCookie,
  getToken,
  isAdmin,
  isAuth,
  setSessionCookie,
};
