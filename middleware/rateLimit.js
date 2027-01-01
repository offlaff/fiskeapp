const { rateLimit, ipKeyGenerator } = require("express-rate-limit");

// Fly's proxy sets Fly-Client-IP. Outside Fly the header can be forged, so it
// is only trusted when the app runs there.
function getClientKey(req) {
  const flyClientIp = process.env.FLY_APP_NAME && req.get("fly-client-ip");
  return ipKeyGenerator(flyClientIp || req.ip);
}

function createLimiter(options) {
  return rateLimit({
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: getClientKey,
    handler: (req, res) => {
      const message = "For mange forsøk. Prøv igjen senere.";
      const isApi = req.originalUrl.startsWith("/api/");
      res
        .status(429)
        .json({ error: isApi ? { code: "too_many", message } : message });
    },
    ...options,
  });
}

// Only failed logins count, so normal use never reaches these limits.
const loginLimiters = [
  createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator: (req) =>
      `${getClientKey(req)}|${String(req.body?.username ?? req.body?.email).trim().toLowerCase()}`,
  }),
  createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 50,
    skipSuccessfulRequests: true,
  }),
];

const registerLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 20,
});

// Messages to an e-mail address, and guesses at links and passwords.
const accountLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 30,
});

const invitationLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 100,
});

// Per person, so it must come after the login check.
const createGroupLimiter = createLimiter({
  keyGenerator: (req) => String(req.user.id),
  windowMs: 24 * 60 * 60 * 1000,
  limit: 10,
});

// New and changed catches, which can hold a photo. Also per person.
const saveCatchLimiter = createLimiter({
  keyGenerator: (req) => String(req.user.id),
  windowMs: 60 * 60 * 1000,
  limit: 120,
});

// Catches and days without one, from people without an account. People on the
// same mobile network can share an address, so it is not very low.
const guestLimiter = createLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 60,
});

// Reports and blocks, also per person. High enough for someone who is being
// bothered, low enough to stop someone from filling the queue.
const reportLimiter = createLimiter({
  keyGenerator: (req) => String(req.user.id),
  windowMs: 24 * 60 * 60 * 1000,
  limit: 40,
});

// A person's whole archive with every photo. Also per person.
const downloadLimiter = createLimiter({
  keyGenerator: (req) => String(req.user.id),
  windowMs: 60 * 60 * 1000,
  limit: 5,
});

module.exports = {
  accountLimiter,
  createGroupLimiter,
  downloadLimiter,
  guestLimiter,
  invitationLimiter,
  loginLimiters,
  registerLimiter,
  reportLimiter,
  saveCatchLimiter,
};
