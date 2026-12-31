// The new app's API, at /api/v1. The rules are in services/, and who may do
// what is in services/accessRules.js.
const express = require("express");
const {
  clearSessionCookie,
  getToken,
  setSessionCookie,
} = require("../middleware/auth");
const {
  accountLimiter,
  createGroupLimiter,
  invitationLimiter,
  loginLimiters,
  registerLimiter,
} = require("../middleware/rateLimit");
const accounts = require("../services/accountService");
const AuthService = require("../services/authService");
const { AppError } = require("../services/errors");
const { canSendMail } = require("../services/mailer");
const {
  createSession,
  endSession,
  getSessionUser,
} = require("../services/sessionService");
const spaces = require("../services/spaceService");

const router = express.Router();
const authService = new AuthService();

router.use(async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  req.body ??= {};
  req.user = await getSessionUser(getToken(req));
  next();
});

function requireLogin(req, res, next) {
  if (!req.user) {
    throw new AppError(401, "not_logged_in", "Du må logge inn.");
  }
  next();
}

async function describeUser(user) {
  return {
    name: user.fullName,
    email: user.email,
    emailVerified: Boolean(user.emailVerifiedAt),
    spaces: await spaces.listSpaces(user),
  };
}

router.post("/auth/register", registerLimiter, async (req, res) => {
  const { fullName, email, password } = req.body;
  const { success, errors } = await authService.validateRegistration(
    { fullName, email, password },
    { needsUsername: false },
  );
  if (!success) {
    throw new AppError(400, "invalid_registration", errors.join(". "));
  }
  const user = await authService.registerUser({ fullName, email, password });
  setSessionCookie(res, await createSession(user.id));
  if (canSendMail()) {
    accounts
      .sendVerification(user)
      .catch((error) => console.error("Verification failed:", error.message));
  }
  res.status(201).json(await describeUser(user));
});

router.post("/auth/login", loginLimiters, async (req, res) => {
  const user = await authService.checkLogin(req.body.email, req.body.password);
  if (!user) {
    throw new AppError(401, "wrong_login", "Feil e-post eller passord.");
  }
  await endSession(getToken(req));
  setSessionCookie(res, await createSession(user.id));
  res.json(await describeUser(user));
});

router.post("/auth/logout", async (req, res) => {
  await endSession(getToken(req));
  clearSessionCookie(res);
  res.status(204).end();
});

router.post(
  "/auth/verification",
  accountLimiter,
  requireLogin,
  async (req, res) => {
    await accounts.sendVerification(req.user);
    res.status(204).end();
  },
);

router.post("/auth/verify-email", accountLimiter, async (req, res) => {
  await accounts.verifyEmail(req.body.token);
  res.status(204).end();
});

router.post("/auth/forgot-password", accountLimiter, (req, res) => {
  accounts.requestPasswordReset(req.body.email);
  res.status(204).end();
});

router.post("/auth/reset-password", accountLimiter, async (req, res) => {
  await accounts.resetPassword(req.body.token, req.body.password);
  res.status(204).end();
});

router.post(
  "/auth/password",
  accountLimiter,
  requireLogin,
  async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    await accounts.changePassword(req.user, currentPassword, newPassword);
    setSessionCookie(res, await createSession(req.user.id));
    res.status(204).end();
  },
);

router.get("/me", requireLogin, async (req, res) => {
  res.json(await describeUser(req.user));
});

router.get("/invitations/:token", invitationLimiter, async (req, res) => {
  res.json(await spaces.getInvitation(req.params.token));
});

router.post(
  "/invitations/:token/accept",
  invitationLimiter,
  requireLogin,
  async (req, res) => {
    res.json(await spaces.acceptInvitation(req.user, req.params.token));
  },
);

router.post("/spaces", requireLogin, createGroupLimiter, async (req, res) => {
  res.status(201).json(await spaces.createGroup(req.user, req.body.name));
});

router.get("/spaces/:slug", async (req, res) => {
  res.json(await spaces.getSpace(req.user, req.params.slug));
});

// Everything below needs a login.
router.use("/spaces/:slug", requireLogin);

router.post("/spaces/:slug/join", async (req, res) => {
  res.json(await spaces.joinSpace(req.user, req.params.slug));
});

router.post("/spaces/:slug/leave", async (req, res) => {
  await spaces.leaveSpace(req.user, req.params.slug);
  res.status(204).end();
});

router.get("/spaces/:slug/members", async (req, res) => {
  res.json(await spaces.listMembers(req.user, req.params.slug));
});

router.post("/spaces/:slug/members/:id/accept", async (req, res) => {
  await spaces.acceptMember(req.user, req.params.slug, req.params.id);
  res.status(204).end();
});

router.patch("/spaces/:slug/members/:id", async (req, res) => {
  const { slug, id } = req.params;
  await spaces.changeRole(req.user, slug, id, req.body.role);
  res.status(204).end();
});

router.delete("/spaces/:slug/members/:id", async (req, res) => {
  await spaces.removeMember(req.user, req.params.slug, req.params.id);
  res.status(204).end();
});

router.get("/spaces/:slug/invitations", async (req, res) => {
  res.json(await spaces.listInvitations(req.user, req.params.slug));
});

router.post("/spaces/:slug/invitations", async (req, res) => {
  const { maxUses, days } = req.body;
  res
    .status(201)
    .json(
      await spaces.createInvitation(req.user, req.params.slug, {
        maxUses,
        days,
      }),
    );
});

router.delete("/spaces/:slug/invitations/:id", async (req, res) => {
  await spaces.revokeInvitation(req.user, req.params.slug, req.params.id);
  res.status(204).end();
});

router.use((req, res) => {
  res.status(404).json({
    error: { code: "not_found", message: "Fant ikke siden." },
  });
});

// Mounted in app.js, so that it also answers for requests that cannot be read.
function sendApiError(error, req, res, next) {
  if (error instanceof AppError) {
    return res
      .status(error.status)
      .json({ error: { code: error.code, message: error.message } });
  }
  if (error.name === "SequelizeUniqueConstraintError") {
    return res.status(409).json({
      error: { code: "conflict", message: "Dette er allerede registrert." },
    });
  }
  if (error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({
      error: { code: "bad_request", message: "Forespørselen er ugyldig." },
    });
  }
  console.error(`${req.method} ${req.route?.path}:`, error.message);
  return res.status(500).json({
    error: { code: "server_error", message: "Noe gikk galt. Prøv igjen." },
  });
}

module.exports = { apiRoutes: router, sendApiError };
