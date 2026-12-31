// Accounts on the /s/:site pages. The new app uses routes/api.js.
var express = require("express");
var router = express.Router();
const db = require("../db");
const AuthService = require("../services/authService");
const authService = new AuthService();
const { isAuth, setSessionCookie } = require("../middleware/auth");
const { loginLimiters, registerLimiter } = require("../middleware/rateLimit");
const { AppError } = require("../services/errors");
const { createSession } = require("../services/sessionService");
const { getRoleInVald } = require("../services/spaceService");

router.post("/register", registerLimiter, async function (req, res) {
  const response = await authService.validateRegistration(req.body);
  if (!response.success) {
    return res.status(400).json({ error: response.errors });
  }
  const space = await db.spaces.findOne({
    where: { valdId: req.valdId, status: "active" },
  });
  if (!space) {
    return res.status(404).json({ error: "Fant ikke valdet." });
  }
  try {
    await authService.registerUser({ ...req.body, space });
    return res.status(201).json({ message: "User registered successfully" });
  } catch (err) {
    if (err.name === "SequelizeUniqueConstraintError") {
      return res
        .status(400)
        .json({ error: "Brukernavnet eller e-posten er allerede i bruk" });
    }
    console.error("Registration failed:", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/login", loginLimiters, async (req, res) => {
  const { username, password } = req.body ?? {};

  try {
    const user = await authService.checkLogin(username, password);
    if (!user) {
      return res.status(401).json({ error: "Feil e-post eller passord" });
    }
    if (!(await getRoleInVald(user.id, req.valdId))) {
      return res.status(403).json({
        error:
          `Kontoen din er ikke medlem her ennå. Åpne /app/sted/${req.vald.site} på dette nettstedet for å bli med.`,
      });
    }
    setSessionCookie(res, await createSession(user.id));
    return res.status(200).json({ message: "Login successful" });
  } catch (err) {
    if (err instanceof AppError) {
      return res.status(err.status).json({ error: err.message });
    }
    console.error("Error logging in:", err.message);
    return res.status(500).json({ error: "Server error" });
  }
});

router.get("/me", isAuth, async (req, res) => {
  const user = req.user;
  return res.status(200).json({
    fullName: user.fullName,
    // Accounts made in the new app have no username, and these pages take a
    // missing one to mean logged out.
    username: user.username || user.email,
    email: user.email,
    phone: user.phone,
    // These pages only tell those who approve catches from everyone else.
    role: req.can("catches.approve") ? "admin" : "user",
  });
});

module.exports = router;
