require("dotenv").config();
const express = require("express");
const db = require("./db");
const cors = require("cors");
const app = express();
const PORT = 3000;
var path = require("path");
const pinRoutes = require("./routes/pins");
const authRoutes = require("./routes/users");
var cookieParser = require("cookie-parser");
const bcrypt = require("bcrypt");
const {
  clearSessionCookie,
  getToken,
  isAdmin,
  isAuth,
} = require("./middleware/auth");
const { endSession } = require("./services/sessionService");
const { apiRoutes, sendApiError } = require("./routes/api");
const PinService = require("./services/pinService");
const { getValdFromParam } = require("./middleware/vald");
const pinService = new PinService();

app.use(cookieParser());

function getSafeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

if (process.env.APP_ENV === "staging") {
  app.use((req, res, next) => {
    res.set("X-Robots-Tag", "noindex, nofollow");
    next();
  });
}

// Answers only when the database does. Fly and the smoke test use it.
app.get("/healthz", async (req, res) => {
  try {
    await db.sequelize.query("SELECT 1");
    res.json({ status: "ok" });
  } catch (error) {
    console.error("Health check failed:", error.message);
    res.status(503).json({ status: "unavailable" });
  }
});

app.use(express.static(path.join(__dirname, "public")));
app.use("/api/v1", apiRoutes);
app.use("/s/:site/users", getValdFromParam, authRoutes);
app.use("/s/:site/pins", getValdFromParam, pinRoutes);

app.set("views", path.join(__dirname, "views"));
app.set("view engine", "ejs");

const coords = {
  center: [process.env.CENTER_LAT, process.env.CENTER_LNG],
  northeast: [process.env.NORTHEAST_LAT, process.env.NORTHEAST_LNG],
  southwest: [process.env.SOUTHWEST_LAT, process.env.SOUTHWEST_LNG],
};

app.get("/", (req, res) => {
  res.redirect("/s/kvaestad");
});

// Printed as a QR code on signs at the valds, so this address can never change.
// Where it leads can, which is why the redirect is temporary.
app.get("/v/:slug", (req, res) => {
  res.redirect(302, `/app/vald/${encodeURIComponent(req.params.slug)}`);
});

app.get("/s/:site", getValdFromParam, async function (req, res, next) {
  const { years, defaultYears } = await pinService.getYearFilters(req.valdId);
  res.render("index", {
    title: "Express",
    user: req.user,
    coords,
    site: req.params.site,
    years,
    defaultYears,
  });
});

app.get(
  "/s/:site/logout",
  getValdFromParam,
  async function (req, res, next) {
    await endSession(getToken(req));
    clearSessionCookie(res);
    res.render("logout", { title: "Express", user: req.user });
  },
);

app.post("/init", async function (req, res) {
  if (
    !process.env.INIT_SECRET ||
    req.headers["x-init-secret"] !== process.env.INIT_SECRET
  ) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const hashedPassword = await bcrypt.hash(process.env.ADMIN_PASSWORD, 10);
  const adminUser = {
    username: "admin",
    fullName: process.env.ADMIN_NAME,
    email: process.env.ADMIN_EMAIL,
    password: hashedPassword,
    role: "admin",
    valdId: 1,
  };
  await db.users.create(adminUser, { ignoreDuplicates: true });
  res.status(200).json({ success: true });
});

app.get(
  "/s/:site/edit/:id",
  getValdFromParam,
  isAuth,
  async function (req, res) {
    const found = await pinService.findPin(req.params.id, req.valdId);

    if (!found) {
      return res.status(404).send("Fangsten finnes ikke");
    }

    const isOwner = found.userId === req.user.id;
    if (!isOwner && !req.can("catches.correct")) {
      return res.status(403).send("Ingen tilgang");
    }

    const pin = await pinService.getPinForEdit(found.id, req.valdId);
    res.render("editFish", {
      pin,
      pinJson: getSafeJson(pin),
      coords,
      site: req.params.site,
    });
  },
);

app.get("/s/:site/login", getValdFromParam, function (req, res, next) {
  res.render("login", {
    title: "Express",
    user: req.user,
    site: req.params.site,
  });
});
app.get("/s/:site/register", getValdFromParam, function (req, res, next) {
  res.render("register", {
    title: "Express",
    user: req.user,
    site: req.params.site,
  });
});
app.get(
  "/s/:site/submitFish",
  getValdFromParam,
  isAuth,
  function (req, res, next) {
    res.render("submitFish", {
      title: "Express",
      user: req.user,
      coords,
      site: req.params.site,
    });
  },
);

app.get(
  "/s/:site/addFish",
  getValdFromParam,
  isAdmin,
  function (req, res, next) {
    res.render("addFish", {
      title: "Express",
      user: req.user,
      coords,
      site: req.params.site,
    });
  },
);

app.get(
  "/s/:site/addFishUser",
  getValdFromParam,
  isAuth,
  function (req, res, next) {
    res.render("addFishUser", {
      title: "Express",
      user: req.user,
      site: req.params.site,
    });
  },
);

app.get("/s/:site/pin/:id", getValdFromParam, async function (req, res) {
  try {
    const pin = await pinService.getPublishedPin(req.params.id, req.valdId);

    if (!pin) {
      return res.status(404).send("Fangsten finnes ikke");
    }

    res.render("pinDetails", {
      pin,
      pinJson: getSafeJson(pin),
      user: req.user,
      site: req.params.site,
      coords,
    });
  } catch (error) {
    console.error(error);
    res.status(500).send("Serverfeil");
  }
});

// The new app. It is built into frontend/dist, see the Dockerfile.
const frontend = path.join(__dirname, "frontend/dist");
app.use("/assets", express.static(path.join(frontend, "assets")));
app.get(["/app", "/app/*path"], (req, res) => {
  res.set("Referrer-Policy", "no-referrer");
  res.sendFile(path.join(frontend, "index.html"));
});

app.use("/api/v1", sendApiError);

module.exports = app;
