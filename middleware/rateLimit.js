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
    handler: (req, res) =>
      res.status(429).json({ error: "For mange forsøk. Prøv igjen senere." }),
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
      `${getClientKey(req)}|${String(req.body?.username).trim().toLowerCase()}`,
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

module.exports = { loginLimiters, registerLimiter };
