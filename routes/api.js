// The new app's API, at /api/v1. The rules are in services/, and who may do
// what is in services/accessRules.js.
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const express = require("express");
const {
  clearSessionCookie,
  getToken,
  setSessionCookie,
} = require("../middleware/auth");
const {
  accountLimiter,
  createGroupLimiter,
  downloadLimiter,
  guestLimiter,
  invitationLimiter,
  loginLimiters,
  registerLimiter,
  reportLimiter,
  saveCatchLimiter,
} = require("../middleware/rateLimit");
const {
  deleteOwnAccount,
  previewDeletion,
} = require("../services/accountDeletionService");
const { exportAccount } = require("../services/accountExportService");
const accounts = require("../services/accountService");
const AuthService = require("../services/authService");
const blocks = require("../services/blockService");
const catches = require("../services/catchService");
const { exportCatches, getSeasons } = require("../services/catchOverview");
const emptyDays = require("../services/emptyDayService");
const { AppError } = require("../services/errors");
const { createGuestCatch } = require("../services/guestService");
const { handleImageUpload } = require("../services/imageUpload");
const { canSendMail } = require("../services/mailer");
const reports = require("../services/reportService");
const {
  createSession,
  endSession,
  getSessionUser,
} = require("../services/sessionService");
const { updateSettings } = require("../services/settingsService");
const spaces = require("../services/spaceService");
const { listCommonSpecies } = require("../services/speciesService");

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
    id: user.id,
    name: user.fullName,
    email: user.email,
    emailVerified: Boolean(user.emailVerifiedAt),
    returnedCount: await catches.countReturned(user),
    // Only for those who handle reports.
    ...(user.handlesReports && {
      openCaseCount: await reports.countOpenCases(user),
    }),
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

// POST so that no link, and no other page, can start it.
router.post("/me/download", requireLogin, downloadLimiter, async (req, res) => {
  const file = await exportAccount(req.user);
  res.type("application/zip");
  await pipeline(Readable.from(file), res).catch((error) => {
    // The answer has started, so all that is left is to break it off.
    console.error("Download stopped:", error.message);
  });
});

router.get("/me/deletion", requireLogin, async (req, res) => {
  res.json(await previewDeletion(req.user));
});

router.post("/me/delete", accountLimiter, requireLogin, async (req, res) => {
  await deleteOwnAccount(req.user, req.body.password);
  clearSessionCookie(res);
  res.status(204).end();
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

// Open to everyone in a vald that shows its catches in public.
router.get("/spaces/:slug/catches", async (req, res) => {
  res.json(await catches.listCatches(req.user, req.params.slug, req.query));
});

router.get("/species", async (req, res) => {
  res.json(await listCommonSpecies());
});

// From the sign at a vald, without an account. The answer says nothing about
// what is stored.
router.post(
  "/spaces/:slug/guest-catches",
  guestLimiter,
  handleImageUpload,
  async (req, res) => {
    await createGuestCatch(req.params.slug, req.body, req.file);
    res.status(204).end();
  },
);

router.post("/spaces/:slug/empty-days", guestLimiter, async (req, res) => {
  const { name, date, submissionId } = req.body;
  await emptyDays.createEmptyDay(req.user, req.params.slug, {
    name,
    date,
    submissionId,
  });
  res.status(204).end();
});

// Everything below about a group or a vald needs a login.
router.use("/spaces/:slug", requireLogin);

router.get("/spaces/:slug/empty-days", async (req, res) => {
  res.json(await emptyDays.listEmptyDays(req.user, req.params.slug));
});

router.delete("/spaces/:slug/empty-days/:id", async (req, res) => {
  const { slug, id } = req.params;
  await emptyDays.deleteEmptyDay(req.user, slug, id);
  res.status(204).end();
});

router.post("/spaces/:slug/join", async (req, res) => {
  res.json(await spaces.joinSpace(req.user, req.params.slug));
});

router.get("/spaces/:slug/sign", async (req, res) => {
  res.json(await spaces.getSignAddress(req.user, req.params.slug));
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

router.post(
  "/spaces/:slug/members/:id/report",
  reportLimiter,
  async (req, res) => {
    const { slug, id } = req.params;
    res
      .status(201)
      .json(await reports.reportMember(req.user, slug, id, req.body));
  },
);

router.post(
  "/spaces/:slug/members/:id/block",
  reportLimiter,
  async (req, res) => {
    await reports.blockMember(req.user, req.params.slug, req.params.id);
    res.status(204).end();
  },
);

router.post("/spaces/:slug/report", reportLimiter, async (req, res) => {
  res
    .status(201)
    .json(await reports.reportSpace(req.user, req.params.slug, req.body));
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

router.post(
  "/spaces/:slug/catches",
  saveCatchLimiter,
  handleImageUpload,
  async (req, res) => {
    const { slug } = req.params;
    res
      .status(201)
      .json(await catches.createCatch(req.user, slug, req.body, req.file));
  },
);

router.get("/spaces/:slug/seasons", async (req, res) => {
  res.json(await getSeasons(req.user, req.params.slug));
});

// POST because every download is written to the log.
router.post("/spaces/:slug/export", async (req, res) => {
  const { year, withHidden } = req.body;
  res
    .type("text/csv")
    .send(await exportCatches(req.user, req.params.slug, { year, withHidden }));
});

router.patch("/spaces/:slug/settings", async (req, res) => {
  const { name, area, species, rules } = req.body;
  res.json(
    await updateSettings(req.user, req.params.slug, {
      name,
      area,
      species,
      rules,
    }),
  );
});

router.get("/spaces/:slug/waiting", async (req, res) => {
  res.json(await catches.listWaiting(req.user, req.params.slug));
});

router.get("/catches", requireLogin, async (req, res) => {
  res.json(await catches.listOwnCatches(req.user));
});

router.get("/catches/:id", async (req, res) => {
  res.json(await catches.getCatch(req.user, req.params.id));
});

// The browser may keep the photo, but must ask every time whether the viewer
// still has access.
async function sendPhoto(req, res, { tag, read }) {
  res.set({
    "Cache-Control": "private, no-cache",
    "Content-Type": "image/jpeg",
    ETag: tag,
    "X-Content-Type-Options": "nosniff",
  });
  if (req.fresh) {
    return res.status(304).end();
  }
  const photo = await read().catch((error) => {
    res.removeHeader("ETag");
    res.removeHeader("Content-Type");
    throw error;
  });
  return res.send(photo);
}

const isSmall = (req) => req.query.size === "small";

router.get("/catches/:id/photo", async (req, res) => {
  await sendPhoto(
    req,
    res,
    await catches.getPhoto(req.user, req.params.id, isSmall(req)),
  );
});

router.use("/catches/:id", requireLogin);

router.patch(
  "/catches/:id",
  saveCatchLimiter,
  handleImageUpload,
  async (req, res) => {
    const { id } = req.params;
    res.json(await catches.updateCatch(req.user, id, req.body, req.file));
  },
);

router.delete("/catches/:id", async (req, res) => {
  await catches.deleteCatch(req.user, req.params.id);
  res.status(204).end();
});

router.post("/catches/:id/remove", async (req, res) => {
  await catches.removeCatch(req.user, req.params.id);
  res.status(204).end();
});

router.post("/catches/:id/review", async (req, res) => {
  const { status, revision, note } = req.body;
  await catches.reviewCatch(req.user, req.params.id, { status, revision, note });
  res.status(204).end();
});

router.post("/catches/:id/report", reportLimiter, async (req, res) => {
  res
    .status(201)
    .json(await reports.reportCatch(req.user, req.params.id, req.body));
});

router.post("/catches/:id/block", reportLimiter, async (req, res) => {
  await reports.blockCatchOwner(req.user, req.params.id);
  res.status(204).end();
});

// What this person has reported, and who they have blocked.
router.get("/safety", requireLogin, async (req, res) => {
  const [blocked, reported] = await Promise.all([
    blocks.listBlocks(req.user),
    reports.listOwnReports(req.user),
  ]);
  res.json({ blocked, reported });
});

router.delete("/blocks/:id", requireLogin, async (req, res) => {
  await blocks.removeBlock(req.user, req.params.id);
  res.status(204).end();
});

// The queue. reportService checks that the person handles reports.
router.use("/cases", requireLogin);
router.use("/reports", requireLogin);

router.get("/cases", async (req, res) => {
  res.json(await reports.listCases(req.user));
});

router.get("/reports/:id/photo", async (req, res) => {
  await sendPhoto(
    req,
    res,
    await reports.getReportPhoto(req.user, req.params.id, isSmall(req)),
  );
});

router.post("/cases/decide", async (req, res) => {
  await reports.decide(req.user, req.body);
  res.status(204).end();
});

router.post("/cases/undo", async (req, res) => {
  await reports.undo(req.user, req.body);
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
      .json({
        error: {
          code: error.code,
          message: error.message,
          ...(error.fields && { fields: error.fields }),
        },
      });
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
